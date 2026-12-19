// Regras puras das gravações: limites, acesso e quem pode comprar (sem banco).
import { test } from "node:test";
import assert from "node:assert/strict";

const {
  RECORDING_LIMITS,
  canBuyRecording,
  resolveRecordingAccess,
  validateRecordingComment,
  validateRecordingDescription,
  validateRecordingPrice,
  validateRecordingStars,
  validateRecordingTitle,
} = await import("@vippin/core/domain/recording");

const now = new Date("2026-12-17T12:00:00Z");
const sellable = {
  published: true,
  status: "ready" as const,
  forSale: true,
  priceCents: 2990,
};

test("título vazio ou acima de 120 caracteres é recusado", () => {
  assert.notEqual(validateRecordingTitle("   "), null);
  assert.notEqual(validateRecordingTitle("a".repeat(121)), null);
  assert.equal(validateRecordingTitle("a".repeat(120)), null);
});

test("descrição acima de 5000 caracteres é recusada", () => {
  assert.notEqual(validateRecordingDescription("a".repeat(5001)), null);
  assert.equal(validateRecordingDescription(""), null);
});

test("preço só é exigido com a venda ligada e fica entre R$ 5 e R$ 5.000", () => {
  assert.notEqual(validateRecordingPrice(true, 499), null);
  assert.notEqual(validateRecordingPrice(true, 500001), null);
  assert.notEqual(validateRecordingPrice(true, null), null);
  assert.notEqual(validateRecordingPrice(true, 1000.5), null);
  assert.equal(validateRecordingPrice(true, 500), null);
  assert.equal(validateRecordingPrice(true, 500000), null);
  assert.equal(validateRecordingPrice(false, null), null);
});

test("comentário vazio ou acima do limite é recusado", () => {
  assert.notEqual(validateRecordingComment("  "), null);
  assert.notEqual(
    validateRecordingComment("a".repeat(RECORDING_LIMITS.commentMaxLength + 1)),
    null,
  );
  assert.equal(validateRecordingComment("Ótima aula"), null);
});

test("estrelas só de 1 a 5, inteiras", () => {
  for (const bad of [0, 6, 2.5, Number.NaN]) {
    assert.notEqual(validateRecordingStars(bad), null, String(bad));
  }
  for (const ok of [1, 3, 5]) assert.equal(validateRecordingStars(ok), null);
});

test("acesso: dono vence membro, membro vence comprador", () => {
  const base = { isOwner: false, membershipActiveUntil: undefined, hasPaidPurchase: false, now };
  assert.equal(
    resolveRecordingAccess({ ...base, isOwner: true, hasActiveMembership: true, hasPaidPurchase: true }),
    "owner",
  );
  assert.equal(
    resolveRecordingAccess({ ...base, hasActiveMembership: true, hasPaidPurchase: true }),
    "member",
  );
  assert.equal(resolveRecordingAccess({ ...base, hasActiveMembership: false, hasPaidPurchase: true }), "buyer");
  assert.equal(resolveRecordingAccess({ ...base, hasActiveMembership: false }), "none");
});

test("membro com assinatura vencida não tem acesso; quem comprou mantém", () => {
  // Bug a evitar: membro vencido continuava assistindo de graça.
  const expired = new Date("2026-12-16T12:00:00Z");
  assert.equal(
    resolveRecordingAccess({
      isOwner: false,
      hasActiveMembership: true,
      membershipActiveUntil: expired,
      hasPaidPurchase: false,
      now,
    }),
    "none",
  );
  assert.equal(
    resolveRecordingAccess({
      isOwner: false,
      hasActiveMembership: true,
      membershipActiveUntil: expired,
      hasPaidPurchase: true,
      now,
    }),
    "buyer",
  );
});

test("só quem é de fora compra gravação publicada, pronta e à venda", () => {
  assert.deepEqual(canBuyRecording("none", sellable), { ok: true });
  assert.deepEqual(canBuyRecording("owner", sellable), { ok: false, reason: "owner" });
  assert.deepEqual(canBuyRecording("member", sellable), { ok: false, reason: "member" });
  assert.deepEqual(canBuyRecording("buyer", sellable), { ok: false, reason: "already_bought" });
  assert.deepEqual(canBuyRecording("none", { ...sellable, published: false }), {
    ok: false,
    reason: "not_available",
  });
  assert.deepEqual(canBuyRecording("none", { ...sellable, status: "uploading" }), {
    ok: false,
    reason: "not_available",
  });
  assert.deepEqual(canBuyRecording("none", { ...sellable, forSale: false }), {
    ok: false,
    reason: "not_for_sale",
  });
});
