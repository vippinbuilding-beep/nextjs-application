// Regressões da revisão do PR #48 (gravações) que dependem do banco, do
// Storage e da AbacatePay falsa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFixture } from "../harness/fixtures.ts";
import { login, request, context } from "../harness/recording-session.ts";
import { pix } from "../harness/fake-payment-factory.ts";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { RECORDINGS_BUCKET } from "@vippin/supabase/constants/buckets";
import { POST as checkout } from "@/app/api/recordings/[id]/checkout/route";
import { POST as startUpload } from "@/app/api/recordings/[id]/upload/route";
import { PATCH as confirmCover, POST as prepareCover } from "@/app/api/recordings/[id]/cover/route";
import { GET as media } from "@/app/api/recordings/[id]/media/route";
import { processAbacatePayEvent } from "@/lib/payments/abacatepay-events";
import { finalizeRecordingPurchase } from "@/lib/payments/recording-finalize";
import { getCreatorPayoutBalance } from "@/lib/payments/creator-withdraw";
import { getRecordingAccess } from "@/lib/recordings/recordings-server";

const DAY = 86400000;

async function setup(t: { after(fn: () => Promise<void>): void }) {
  const f = await createFixture();
  const db = createSupabaseAdminClient();
  const id = crypto.randomUUID();
  t.after(async () => {
    const { data } = await db.storage.from(RECORDINGS_BUCKET).list(`${f.creatorId}/${id}`);
    if (data?.length) await db.storage.from(RECORDINGS_BUCKET).remove(data.map((o) => `${f.creatorId}/${id}/${o.name}`));
    await db.from("recording_purchases").delete().eq("creator_id", f.creatorId);
    await f.cleanup();
  });
  await db.from("recordings").insert({ id, area_id: f.areaId, creator_id: f.creatorId, title: "Aula",
    slug: "aula", status: "ready", published: true, for_sale: true, price_cents: 5000,
    storage_path: `${f.creatorId}/${id}/video.mp4` }).throwOnError();
  const purchase = async (key: string) =>
    (await db.from("recording_purchases").select().eq("id", key).single().throwOnError()).data;
  return { f, db, id, purchase };
}

test("membro inadimplente (em carência) continua assistindo", async (t) => {
  // Bug: o filtro era `status = 'ativa'` e o membro em carência perdia o acesso e podia pagar pela gravação.
  const { f, db, id } = await setup(t);
  await db.from("memberships").insert({ area_id: f.areaId, plan_id: f.planId, user_id: f.memberId,
    status: "inadimplente", source: "subscription", active_until: new Date(Date.now() + 5 * DAY).toISOString(),
  }).throwOnError();
  assert.equal(await getRecordingAccess(id, f.memberId), "member");
  assert.ifError((await db.storage.from(RECORDINGS_BUCKET).upload(`${f.creatorId}/${id}/video.mp4`,
    new Uint8Array([1]), { contentType: "video/mp4" })).error);
  await login(f.memberId);
  assert.equal((await media(request(), context(id))).status, 302);
  assert.equal((await checkout(request(), context(id))).status, 400);
});

test("Pix de gravação sai sem travessão, Pix pago depois de expirar vale e estorno corta o acesso", async (t) => {
  const { f, db, id, purchase } = await setup(t);
  await login(f.memberId);
  pix.chargeStatus = "pending";
  const response = await checkout(request(), context(id));
  assert.equal(response.status, 200);
  const { purchaseId } = await response.json();
  // Bug: a descrição "Gravação — Vippin" tinha travessão e a AbacatePay recusava todo Pix de gravação.
  assert.match(pix.charges.at(-1)!.description ?? "", /^[\x20-\x7E]+$/);

  // Bug: a compra virava `expired` pelo prazo e o webhook do Pix pago logo depois era descartado.
  await db.from("recording_purchases").update({ charge_expires_at: new Date(Date.now() - 1000).toISOString() })
    .eq("id", purchaseId).throwOnError();
  assert.equal(await finalizeRecordingPurchase(purchaseId), "not_paid");
  assert.equal((await purchase(purchaseId)).status, "expired");
  pix.chargeStatus = "paid";
  const chargeId = (await purchase(purchaseId)).abacate_charge_id;
  const event = (name: string) => processAbacatePayEvent({ id: crypto.randomUUID(), event: name, data: {
    transparent: { id: chargeId, metadata: { recordingPurchaseId: purchaseId } },
  } });
  await event("transparent.completed");
  assert.equal((await purchase(purchaseId)).status, "paid");
  assert.equal(await getRecordingAccess(id, f.memberId), "buyer");

  // Bug: disputa e estorno de gravação eram ignorados; o comprador seguia com acesso e o criador recebia o repasse.
  await event("checkout.disputed");
  assert.equal((await purchase(purchaseId)).status, "disputed");
  assert.equal((await purchase(purchaseId)).transfer_status, "held");
  assert.equal(await getRecordingAccess(id, f.memberId), "none");
  assert.equal((await getCreatorPayoutBalance(f.creatorId)).accruedCents, 0);
  await event("checkout.lost");
  assert.equal((await purchase(purchaseId)).status, "refunded");
  assert.equal((await purchase(purchaseId)).transfer_status, "refunded");
  await event("checkout.refunded");
  assert.equal((await purchase(purchaseId)).status, "refunded");
});

test("trocar o vídeo de gravação pronta e não publicada funciona pelo navegador", async (t) => {
  const { f, db, id } = await setup(t);
  const path = `${f.creatorId}/${id}/video.mp4`;
  const session = await login(f.creatorId);
  // Publicada: a troca é recusada com uma mensagem que diz o que fazer.
  const refused = await startUpload(request({ fileName: "v.mp4", sizeBytes: 10, mimeType: "video/mp4" }), context(id));
  assert.equal(refused.status, 400);
  await db.from("recordings").update({ published: false }).eq("id", id).throwOnError();
  // Bug: "Trocar vídeo" numa gravação pronta sempre dava 400 "O vídeo já está pronto.".
  const started = await startUpload(request({ fileName: "v.mp4", sizeBytes: 10, mimeType: "video/mp4" }), context(id));
  assert.equal(started.status, 200);
  assert.equal((await db.from("recordings").select("status").eq("id", id).single().throwOnError()).data.status, "uploading");
  // Bug: o uploader manda `x-upsert` e o Storage exige SELECT, que o bucket não tinha.
  for (let i = 0; i < 2; i++) {
    const { error } = await session.storage.from(RECORDINGS_BUCKET)
      .upload(path, new Uint8Array([i]), { contentType: "video/mp4", upsert: true });
    assert.ifError(error);
  }
});

test("capa só é gravada depois do upload e a anterior é apagada", async (t) => {
  // Bug: `cover_path` era salvo antes do upload; se o envio falhava, a capa aparecia quebrada.
  const { f, db, id } = await setup(t);
  await login(f.creatorId);
  const bucket = db.storage.from(RECORDINGS_BUCKET);
  const cover = () => db.from("recordings").select("cover_path").eq("id", id).single().throwOnError();
  const prepare = async () => (await (await prepareCover(
    request({ fileName: "c.png", sizeBytes: 3, mimeType: "image/png" }), context(id))).json()).objectPath as string;
  const confirm = (objectPath: string) => confirmCover(request({ objectPath }), context(id));

  const first = await prepare();
  assert.equal((await cover()).data.cover_path, null);
  assert.equal((await confirm(first)).status, 400);
  assert.equal((await cover()).data.cover_path, null);
  assert.ifError((await bucket.upload(first, new Uint8Array([1, 2, 3]), { contentType: "image/png" })).error);
  assert.equal((await confirm(first)).status, 200);
  assert.equal((await cover()).data.cover_path, first);

  const second = await prepare();
  assert.ifError((await bucket.upload(second, new Uint8Array([1, 2, 3]), { contentType: "image/png" })).error);
  assert.equal((await confirm(second)).status, 200);
  assert.equal((await cover()).data.cover_path, second);
  assert.equal((await bucket.info(first)).data, null);
  assert.equal((await confirm(`${f.creatorId}/${crypto.randomUUID()}/cover-${crypto.randomUUID()}.png`)).status, 400);
});
