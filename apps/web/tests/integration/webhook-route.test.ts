// Regressões da rota do webhook da AbacatePay (07a): autenticação, corpo,
// caixa de entrada (reserva, repetido, concorrente) e falha que libera a
// reserva para o reenvio. Chama o handler de verdade, com a caixa de
// entrada do banco de teste. Rodar: ver apps/web/tests/README.md.
import "../harness/env.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { assertTestDatabase } from "../harness/fixtures.ts";

assertTestDatabase();
const { NextRequest } = await import("next/server");
const { POST } = await import("@/app/api/webhooks/abacatepay/route");
const { ABACATEPAY_WEBHOOK_PUBLIC_KEY } = await import(
  "@vippin/supabase/infrastructure/abacatepay/abacatepay-webhook"
);
const { createSupabaseAdminClient } = await import("@vippin/supabase/client/admin");

const admin = createSupabaseAdminClient();
const SECRET = `teste-${randomUUID()}`;
const run = randomUUID().slice(0, 8);
const ids: string[] = [];
const eventId = (name: string) => {
  const id = `log_teste_${run}_${name}`;
  ids.push(id);
  return id;
};

function request(body: unknown, opts: { secret?: string | null; signature?: string | null } = {}) {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const signature =
    opts.signature === undefined
      ? createHmac("sha256", ABACATEPAY_WEBHOOK_PUBLIC_KEY).update(raw).digest("base64")
      : opts.signature;
  const secret = opts.secret === undefined ? SECRET : opts.secret;
  const url = `https://vippin.test/api/webhooks/abacatepay${secret ? `?webhookSecret=${secret}` : ""}`;
  return new NextRequest(url, {
    method: "POST",
    body: raw,
    headers: { "content-type": "application/json", ...(signature ? { "x-webhook-signature": signature } : {}) },
  });
}

const previousSecret = process.env.ABACATEPAY_WEBHOOK_SECRET;
process.env.ABACATEPAY_WEBHOOK_SECRET = SECRET;

test("sem o segredo configurado: 500 (a AbacatePay reenvia; 401 se perderia)", async () => {
  delete process.env.ABACATEPAY_WEBHOOK_SECRET;
  try {
    const response = await POST(request({ id: eventId("semsegredo"), event: "x" }));
    assert.equal(response.status, 500);
  } finally {
    process.env.ABACATEPAY_WEBHOOK_SECRET = SECRET;
  }
});

test("segredo errado ou ausente: 401", async () => {
  assert.equal((await POST(request({ id: eventId("errado"), event: "x" }, { secret: "outro" }))).status, 401);
  assert.equal((await POST(request({ id: eventId("ausente"), event: "x" }, { secret: null }))).status, 401);
});

test("assinatura HMAC inválida ou ausente: 401", async () => {
  assert.equal((await POST(request({ id: eventId("hmac"), event: "x" }, { signature: "x" }))).status, 401);
  assert.equal((await POST(request({ id: eventId("semhmac"), event: "x" }, { signature: null }))).status, 401);
});

test("corpo que não é objeto: 400", async () => {
  assert.equal((await POST(request("[1,2]"))).status, 400);
  assert.equal((await POST(request("não é json"))).status, 400);
});

test("checkout.completed de assinatura: 200 e ignorado; repetido vira duplicate", async () => {
  const id = eventId("checkout");
  const body = { id, event: "checkout.completed", data: { checkout: { id: "bill_x", frequency: "SUBSCRIPTION" } } };
  assert.equal((await POST(request(body))).status, 200);
  const again = await (await POST(request(body))).json();
  assert.equal(again.duplicate, true);
});

test("entrega concorrente do mesmo evento: 503 (a AbacatePay só reenvia 5xx)", async () => {
  const id = eventId("concorrente");
  await admin.from("payment_webhook_events").insert({
    id,
    event: "checkout.completed",
    payload: { id, event: "checkout.completed" },
    processing_started_at: new Date().toISOString(),
    attempts: 1,
  });
  assert.equal((await POST(request({ id, event: "checkout.completed", data: {} }))).status, 503);
});

test("falha no processamento: 500, erro registrado e reserva liberada para o reenvio", async () => {
  const id = eventId("falha");
  const response = await POST(
    request({ id, event: "transparent.completed", data: { transparent: { id: "pix_char_x", metadata: { orderId: "nao-e-uuid" } } } })
  );
  assert.equal(response.status, 500);
  const { data } = await admin
    .from("payment_webhook_events")
    .select("processed_at, processing_started_at, last_error")
    .eq("id", id)
    .single();
  assert.equal(data!.processed_at, null);
  assert.equal(data!.processing_started_at, null, "reserva liberada");
  assert.ok(data!.last_error);
});

after(async () => {
  if (previousSecret === undefined) delete process.env.ABACATEPAY_WEBHOOK_SECRET;
  else process.env.ABACATEPAY_WEBHOOK_SECRET = previousSecret;
  await admin.from("payment_webhook_events").delete().in("id", ids);
});
