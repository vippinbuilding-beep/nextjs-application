import assert from "node:assert/strict";
import { test } from "node:test";
import { createFixture } from "../harness/fixtures.ts";
import { login } from "../harness/recording-session.ts";

// Pedido do dono (19/12/2026): o criador troca só o banner da coluna da área,
// sem mexer na capa. O banco só aceita um banner na pasta do próprio criador
// e da própria área, e só o dono da área consegue trocá-lo.
test("only the area owner sets a banner, inside their own folder", async (t) => {
  const f = await createFixture();
  t.after(() => f.cleanup());
  const owner = await login(f.creatorId);
  const own = `${f.creatorId}/${f.areaId}/banner-1-capa.png`;
  const { data } = await owner.from("member_areas")
    .update({ banner_path: own, banner_mime: "image/png" })
    .eq("id", f.areaId).select("banner_path, cover_path").single().throwOnError();
  assert.equal(data.banner_path, own);

  for (const bad of [
    `${f.memberId}/${f.areaId}/banner-1-capa.png`,
    `${f.creatorId}/${crypto.randomUUID()}/banner-1-capa.png`,
    `${f.creatorId}/${f.areaId}/cover-1-capa.png`,
  ]) {
    const { error } = await owner.from("member_areas").update({ banner_path: bad }).eq("id", f.areaId);
    assert.ok(error, `aceitou ${bad}`);
  }

  const member = await login(f.memberId);
  const { data: changed } = await member.from("member_areas")
    .update({ banner_path: null }).eq("id", f.areaId).select("id");
  assert.deepEqual(changed ?? [], []);
});

// Pedido do dono (19/12/2026): logo da comunidade na barra das áreas, só o dono troca.
test("only the area owner sets a logo, inside their own folder", async (t) => {
  const f = await createFixture();
  t.after(() => f.cleanup());
  const owner = await login(f.creatorId);
  const own = `${f.creatorId}/${f.areaId}/logo-1-marca.png`;
  await owner.from("member_areas").update({ logo_path: own, logo_mime: "image/png" })
    .eq("id", f.areaId).throwOnError();
  const { error } = await owner.from("member_areas")
    .update({ logo_path: `${f.creatorId}/${f.areaId}/banner-1-marca.png` }).eq("id", f.areaId);
  assert.ok(error);
  const member = await login(f.memberId);
  const { data } = await member.from("member_areas").update({ logo_path: null }).eq("id", f.areaId).select("id");
  assert.deepEqual(data ?? [], []);
});
