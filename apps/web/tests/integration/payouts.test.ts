// Regressões de repasse, reembolso, disputa e retenção das cobranças de
// assinatura, contra o banco de teste com Pix e AbacatePay falsos. Cada
// cenário nasceu de um bug achado em revisão.
// Rodar: ver apps/web/tests/README.md.
import "../harness/env.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createFixture } from "../harness/fixtures.ts";

const { fake, pix } = (await import("@vippin/supabase/factories/payment-factory")) as never as {
  fake: Record<string, any>;
  pix: Record<string, any>;
};
const { getCreatorPayoutBalance, withdrawCreatorPayout } = await import("@/lib/payments/creator-withdraw");
const { runRetryFailedPayments } = await import("@/lib/payments/retry-failed-payments");
const { handleSubscriptionEvent } = await import("@/lib/member-subscriptions/sync-server");
const { processAbacatePayEvent } = await import("@/lib/payments/abacatepay-events");
const { createSupabaseAdminClient } = await import("@vippin/supabase/client/admin");
assert.ok(pix, "rode com VIPPIN_FAKE_GATEWAY=1 (Pix falso)");

const fx = await createFixture();
const admin = createSupabaseAdminClient();
const AREA = fx.areaId;
const PLAN = fx.planId;
const CREATOR = fx.creatorId;
const U = fx.memberId;
const ROW = fx.rowId;
const SUBS = `subs_fake_${fx.tag}`;
const BILL = `bill_fake_${fx.tag}`;
const DAY = 86400000;
const tag = `t${fx.tag}`;
let n = 0;
async function charge(fields: Record<string, unknown> = {}) {
  n += 1;
  const paid = new Date(Date.now() - 40 * DAY);
  const { data, error } = await admin.from("membership_charges").insert({
    subscription_id: ROW, area_id: AREA, creator_id: CREATOR, user_id: U, abacate_payment_id: `card_${tag}_${n}`,
    payment_method: "card", amount_cents: 2990, gateway_fee_cents: 190, platform_fee_cents: 56, creator_net_cents: 2744,
    paid_at: paid.toISOString(), funds_available_at: new Date(paid.getTime() + 30 * DAY).toISOString(), ...fields,
  }).select("id, abacate_payment_id").single();
  if (error) throw new Error(error.message);
  return data!;
}
const get = async (id: string) => (await admin.from("membership_charges").select("status, dispute_status, transfer_status, transfer_error, abacate_transfer_id, refunded_at").eq("id", id).single()).data!;

test("saldo: só entra a cobrança liberada e sem disputa; a do cartão aguarda", async () => {
  const before = await getCreatorPayoutBalance(CREATOR);
  await charge();                                                         // liberada
  await charge({ funds_available_at: new Date(Date.now() + 5 * DAY).toISOString(), paid_at: new Date(Date.now() - 25 * DAY).toISOString() }); // aguardando
  await charge({ status: "disputed", dispute_status: "open", transfer_status: "held" });
  await charge({ status: "refunded", refunded_at: new Date().toISOString(), transfer_status: "refunded" });
  await charge({ dispute_status: "won" });                               // disputa ganha: paga
  const b = await getCreatorPayoutBalance(CREATOR);
  assert.equal(b.membershipCount - before.membershipCount, 2);
  assert.equal(b.accruedCents - before.accruedCents, 2 * 2744);
  assert.equal(b.awaitingReleaseCents - before.awaitingReleaseCents, 2744);
  assert.ok(b.nextReleaseAt);
});

test("saque falha: parcelas ficam failed; o cron tenta de novo e envia", async () => {
  pix.fail = true;
  const r = await withdrawCreatorPayout(CREATOR);
  assert.equal(r.ok, false);
  // O repasse sai por parcela (migration 20270104): quem falha é a parcela.
  const { data: mine } = await admin.from("membership_charges").select("id").like("abacate_payment_id", `card_${tag}_%`);
  const { data: failed } = await admin.from("membership_charge_parcels").select("*").in("charge_id", mine!.map((c) => c.id)).eq("transfer_status", "failed");
  assert.equal(failed!.length, 2);
  assert.ok(failed!.every((f: any) => f.transfer_error));
  // O cron só pega falhas com mais de 5 min: envelhece sem passar pelo gatilho de updated_at.
  const ids = [...new Set(failed!.map((f: any) => f.charge_id as string))];
  await admin.from("membership_charge_parcels").delete().in("id", failed!.map((f: any) => f.id));
  await admin.from("membership_charge_parcels").insert(failed!.map((row: any) => ({ ...row, updated_at: new Date(Date.now() - 10 * 60000).toISOString() })));
  pix.fail = false;
  const sentBefore = pix.sent.length;
  const summary = await runRetryFailedPayments({ creatorId: CREATOR });
  assert.equal(summary.creatorRepassesSucceeded, 1, JSON.stringify(summary));
  assert.equal(pix.sent.length - sentBefore, 1);
  for (const id of ids) {
    const c = await get(id);
    assert.equal(c.transfer_status, "sent");
    assert.match(c.abacate_transfer_id!, /^tran_fake_/);
    assert.equal(c.transfer_error, null);
  }
  // Nada mais para sacar dessas cobranças.
  const again = await withdrawCreatorPayout(CREATOR);
  assert.equal(again.ok, false);
});

test("saque direto marca sent", async () => {
  const c = await charge();
  const r = await withdrawCreatorPayout(CREATOR);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.membershipCount, 1);
  assert.equal((await get(c.id)).transfer_status, "sent");
});

async function rowCancelledWithMembership() {
  await admin.from("memberships").delete().eq("area_id", AREA).eq("user_id", U);
  const { data: m } = await admin.from("memberships").insert({ area_id: AREA, user_id: U, plan_id: PLAN, status: "ativa", source: "subscription", active_until: new Date(Date.now() + 20 * DAY).toISOString() }).select("id").single();
  await admin.from("member_subscriptions").update({ status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro", abacate_subscription_id: SUBS, membership_id: m!.id, abacate_checkout_id: BILL }).eq("id", ROW);
  return m!.id as string;
}

test("reembolso pelo portal (cancelled): cobrança estornada, repasse cancelado, aviso", async () => {
  await rowCancelledWithMembership();
  const c = await charge({ funds_available_at: new Date(Date.now() + 9 * DAY).toISOString(), paid_at: new Date(Date.now() - 2 * DAY).toISOString() });
  fake.subscription = { id: SUBS, status: "cancelled", method: "card", amountCents: 2990, currentPeriodEnd: "2027-01-30" };
  const { count: before } = await admin.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", U).eq("type", "membership_refunded");
  const ev = { eventId: "log_fake07d_refund", type: "cancelled", devMode: true, subscriptionId: SUBS, subscriptionStatus: "cancelled", checkoutExternalId: ROW, metadata: {},
    cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal", payment: { id: c.abacate_payment_id, amountCents: 2990, method: "card", status: "REFUNDED" } } as any;
  await handleSubscriptionEvent(ev);
  await handleSubscriptionEvent(ev);
  const after = await get(c.id);
  assert.deepEqual([after.status, after.transfer_status, !!after.refunded_at], ["refunded", "refunded", true]);
  const { count } = await admin.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", U).eq("type", "membership_refunded");
  assert.equal((count ?? 0) - (before ?? 0), 1, "um aviso só");
  assert.equal((await admin.from("memberships").select("status").eq("area_id", AREA).eq("user_id", U).single()).data!.status, "cancelada");
});

test("disputa (cancelled dispute_opened): repasse travado", async () => {
  await rowCancelledWithMembership();
  const c = await charge({ funds_available_at: new Date(Date.now() + 9 * DAY).toISOString(), paid_at: new Date(Date.now() - 2 * DAY).toISOString() });
  await handleSubscriptionEvent({ eventId: "log_fake07d_dispute", type: "cancelled", devMode: true, subscriptionId: SUBS, subscriptionStatus: "cancelled", checkoutExternalId: ROW, metadata: {},
    cancelledDueTo: "dispute_opened", payment: { id: c.abacate_payment_id, amountCents: 2990, method: "card", status: "APPROVED" } } as any);
  const d = await get(c.id);
  assert.deepEqual([d.status, d.dispute_status, d.transfer_status], ["disputed", "open", "held"]);
  // Perdida (checkout.lost): repasse não sai mais.
  await processAbacatePayEvent({ id: "log_fake07d_lost", event: "checkout.lost", data: { checkout: { id: BILL, externalId: ROW, frequency: "SUBSCRIPTION" }, payment: { id: c.abacate_payment_id } } } as any);
  const l = await get(c.id);
  assert.deepEqual([l.status, l.dispute_status, l.transfer_status], ["disputed", "lost", "refunded"]);
});

test("checkout.refunded: estorna; repasse já enviado fica e alerta", async () => {
  await rowCancelledWithMembership();
  const c = await charge({ transfer_status: "sent", abacate_transfer_id: "tran_fake_old" });
  await processAbacatePayEvent({ id: "log_fake07d_ref2", event: "checkout.refunded", data: { checkout: { id: BILL, externalId: ROW, frequency: "SUBSCRIPTION" }, payment: { id: c.abacate_payment_id } } } as any);
  const r = await get(c.id);
  assert.deepEqual([r.status, r.transfer_status], ["refunded", "sent"]);
  assert.equal((await admin.from("memberships").select("status").eq("area_id", AREA).eq("user_id", U).single()).data!.status, "cancelada");
});

test("checkout.refunded de assinatura ainda ativa: estorna sem cortar o acesso", async () => {
  const mid = await rowCancelledWithMembership();
  await admin.from("member_subscriptions").update({ status: "ativa", canceled_at: null, canceled_by: null }).eq("id", ROW);
  const c = await charge();
  await processAbacatePayEvent({ id: "log_fake07d_ref3", event: "checkout.refunded", data: { checkout: { id: BILL, externalId: ROW, frequency: "SUBSCRIPTION" }, payment: { id: c.abacate_payment_id } } } as any);
  assert.equal((await get(c.id)).status, "refunded");
  assert.equal((await admin.from("memberships").select("status").eq("id", mid).single()).data!.status, "ativa");
});

test("estorno durante o saque: não vira sent (fica refunded) e o resto é repassado", async () => {
  const a = await charge();
  const b = await charge();
  pix.onSend = async () => {
    await admin.from("membership_charges").update({ status: "refunded", refunded_at: new Date().toISOString(), transfer_status: "refunded" }).eq("id", b.id);
  };
  const r = await withdrawCreatorPayout(CREATOR);
  assert.equal(r.ok, true, r.error);
  assert.equal((await get(a.id)).transfer_status, "sent");
  const gb = await get(b.id);
  assert.deepEqual([gb.status, gb.transfer_status], ["refunded", "refunded"]);
});

test("disputa perdida depois de estornada: só registra lost, sem erro", async () => {
  await rowCancelledWithMembership();
  const c = await charge({ status: "refunded", refunded_at: new Date().toISOString(), transfer_status: "refunded" });
  await processAbacatePayEvent({ id: "log_fake07d_lost2", event: "checkout.lost", data: { checkout: { id: BILL, externalId: ROW, frequency: "SUBSCRIPTION" }, payment: { id: c.abacate_payment_id } } } as any);
  const l = await get(c.id);
  assert.deepEqual([l.status, l.dispute_status, l.transfer_status], ["refunded", "lost", "refunded"]);
});

test("reembolso de pagamento ainda não registrado: não marca outra cobrança; acesso já cortado; falha para reenviar", async () => {
  await admin.from("memberships").delete().eq("area_id", AREA).eq("user_id", U);
  const { data: m } = await admin.from("memberships").insert({ area_id: AREA, user_id: U, plan_id: PLAN, status: "ativa", source: "subscription", active_until: new Date(Date.now() + 20 * DAY).toISOString() }).select("id").single();
  await admin.from("member_subscriptions").update({ status: "ativa", canceled_at: null, canceled_by: null, abacate_subscription_id: SUBS, membership_id: m!.id, current_period_end: new Date(Date.now() + 20 * DAY).toISOString() }).eq("id", ROW);
  const old = await charge();
  fake.subscription = { id: SUBS, status: "cancelled", method: "card", amountCents: 2990, currentPeriodEnd: "2027-01-30" };
  const ev = { eventId: "log_fake07d_unknown", type: "cancelled", devMode: true, subscriptionId: SUBS, subscriptionStatus: "cancelled", checkoutExternalId: ROW, metadata: {},
    cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal", payment: { id: `card_${tag}_naoregistrado`, amountCents: 2990, method: "card", status: "REFUNDED" } } as any;
  await assert.rejects(() => handleSubscriptionEvent(ev), /ainda não registrada/);
  assert.equal((await get(old.id)).status, "paid", "outra cobrança intocada");
  assert.equal((await admin.from("memberships").select("status").eq("id", m!.id).single()).data!.status, "cancelada");
  // Reenvio: idempotente no acesso, falha de novo no estorno até a cobrança existir.
  await assert.rejects(() => handleSubscriptionEvent(ev), /ainda não registrada/);
  await charge({ abacate_payment_id: `card_${tag}_naoregistrado` });
  await handleSubscriptionEvent(ev);
  const { data: rc } = await admin.from("membership_charges").select("status").eq("abacate_payment_id", `card_${tag}_naoregistrado`).single();
  assert.equal(rc!.status, "refunded");
});

test("saques em paralelo: um Pix só", async () => {
  await charge();
  await charge();
  pix.delayMs = 800;
  const sentBefore = pix.sent.length;
  try {
    const results = await Promise.all([1, 2, 3, 4].map(() => withdrawCreatorPayout(CREATOR)));
    assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
    assert.equal(pix.sent.length - sentBefore, 1);
    assert.ok(results.some((r) => r.error?.includes("andamento")), JSON.stringify(results));
  } finally {
    pix.delayMs = 0;
  }
  const { count } = await admin.from("creator_payout_locks").select("creator_id", { count: "exact", head: true }).eq("creator_id", CREATOR);
  assert.equal(count, 0, "reserva liberada");
});

test("clique durante o Pix de outro saque: 'em andamento', não 'em conferência'", async () => {
  // Bug: com o Pix saindo (reserva com `sending:`), um segundo clique dizia
  // que o saque estava em conferência pela equipe.
  await admin.from("creator_payout_locks").delete().eq("creator_id", CREATOR);
  await admin.from("creator_payout_locks").insert({ creator_id: CREATOR, stuck_transfer_id: `sending:withdraw-${CREATOR}-agora` });
  try {
    const r = await withdrawCreatorPayout(CREATOR);
    assert.equal(r.ok, false);
    assert.match(r.error!, /andamento/);
  } finally {
    await admin.from("creator_payout_locks").delete().eq("creator_id", CREATOR);
  }
});

test("reserva velha (função caiu) é retomada", async () => {
  await admin.from("creator_payout_locks").insert({ creator_id: CREATOR, locked_at: new Date(Date.now() - 20 * 60000).toISOString() });
  await charge();
  const r = await withdrawCreatorPayout(CREATOR);
  assert.equal(r.ok, true, r.error);
});

test("Pix saiu e o banco falhou ao marcar: não vira failed nem lança", async () => {
  const { recordPayoutSent } = await import("@/lib/payments/payout-lock");
  let calls = 0;
  await recordPayoutSent(async () => { calls += 1; throw new Error("banco fora"); }, { creatorId: CREATOR, transferId: "tran_x" });
  assert.equal(calls, 3, "tenta 3 vezes");
  const { data: held } = await admin.from("creator_payout_locks").select("stuck_transfer_id").eq("creator_id", CREATOR).single();
  assert.equal(held!.stuck_transfer_id, "tran_x", "mesmo sem reserva, prende o criador");
  await admin.from("creator_payout_locks").delete().eq("creator_id", CREATOR);
  let ok = 0;
  await recordPayoutSent(async () => { ok += 1; if (ok < 2) throw new Error("piscou"); }, { creatorId: CREATOR, transferId: "tran_y" });
  assert.equal(ok, 2, "segunda tentativa marca");
});

test("Pix saiu e nada foi marcado: saques do criador ficam travados até resolver", async () => {
  const { withCreatorPayoutLock, recordPayoutSent } = await import("@/lib/payments/payout-lock");
  await charge();
  try {
    await withCreatorPayoutLock(CREATOR, () =>
      recordPayoutSent(async () => { throw new Error("banco fora"); }, { creatorId: CREATOR, transferId: "tran_preso" })
    );
    const { data: lock } = await admin.from("creator_payout_locks").select("stuck_transfer_id").eq("creator_id", CREATOR).single();
    assert.equal(lock!.stuck_transfer_id, "tran_preso", "reserva presa");
    const sentBefore = pix.sent.length;
    const r = await withdrawCreatorPayout(CREATOR);
    assert.equal(r.ok, false);
    assert.equal(pix.sent.length, sentBefore, "nenhum Pix novo");
    // Mesmo velha, a reserva presa não é retomada.
    await admin.from("creator_payout_locks").update({ locked_at: new Date(Date.now() - 60 * 60000).toISOString() }).eq("creator_id", CREATOR);
    assert.equal((await withdrawCreatorPayout(CREATOR)).ok, false);
    assert.equal(pix.sent.length, sentBefore);
  } finally {
    await admin.from("creator_payout_locks").delete().eq("creator_id", CREATOR);
  }
  // Resolvido à mão: o saque volta a funcionar.
  assert.equal((await withdrawCreatorPayout(CREATOR)).ok, true);
});

test("Pix sem resposta clara (rede): não marca failed, trava o criador, cron não reenvia", async () => {
  const c = await charge();
  pix.networkError = true;
  try {
    const r = await withdrawCreatorPayout(CREATOR);
    assert.equal(r.ok, false);
    assert.match(r.error!, /confirmar o saque/);
  } finally {
    pix.networkError = false;
  }
  assert.equal((await get(c.id)).transfer_status, "pending", "não virou failed");
  const { data: lock } = await admin.from("creator_payout_locks").select("stuck_transfer_id").eq("creator_id", CREATOR).single();
  assert.match(lock!.stuck_transfer_id!, /^unknown:withdraw-/);
  const sentBefore = pix.sent.length;
  assert.equal((await withdrawCreatorPayout(CREATOR)).ok, false, "travado");
  assert.equal(pix.sent.length, sentBefore);
  await admin.from("creator_payout_locks").delete().eq("creator_id", CREATOR);
  assert.equal((await withdrawCreatorPayout(CREATOR)).ok, true, "resolvido à mão, volta a sacar");
});

test("função morreu durante o Pix (reserva sending: velha): travado, mensagem de conferência, sem Pix", async () => {
  await charge();
  await admin.from("creator_payout_locks").insert({ creator_id: CREATOR, locked_at: new Date(Date.now() - 60 * 60000).toISOString(), stuck_transfer_id: "sending:withdraw-x" });
  try {
    const sentBefore = pix.sent.length;
    const r = await withdrawCreatorPayout(CREATOR);
    assert.equal(r.ok, false);
    assert.match(r.error!, /em conferência/);
    assert.equal(pix.sent.length, sentBefore);
  } finally {
    await admin.from("creator_payout_locks").delete().eq("creator_id", CREATOR);
  }
});

test("saque normal grava a intenção e libera a reserva no fim", async () => {
  await charge();
  const r = await withdrawCreatorPayout(CREATOR);
  assert.equal(r.ok, true, r.error);
  const { count } = await admin.from("creator_payout_locks").select("creator_id", { count: "exact", head: true }).eq("creator_id", CREATOR);
  assert.equal(count, 0);
  // Recusa clara também libera.
  await charge();
  pix.fail = true;
  try { assert.equal((await withdrawCreatorPayout(CREATOR)).ok, false); } finally { pix.fail = false; }
  const { count: after } = await admin.from("creator_payout_locks").select("creator_id", { count: "exact", head: true }).eq("creator_id", CREATOR);
  assert.equal(after, 0, "recusa clara não trava");
});

test("criador corta acesso pago: repasse do período em curso fica retido; acesso manual não retém", async () => {
  const { cancelLiveSubscriptions } = await import("@/lib/member-subscriptions/cancel-server");
  const now = Date.now();
  const emCurso = await charge({ period_start: new Date(now - 5 * DAY).toISOString(), period_end: new Date(now + 300 * DAY).toISOString() });
  const encerrado = await charge({ period_start: new Date(now - 60 * DAY).toISOString(), period_end: new Date(now - 30 * DAY).toISOString() });
  await cancelLiveSubscriptions({ areaId: AREA, userId: U }, "manual_access");
  assert.equal((await get(emCurso.id)).transfer_status, "pending", "acesso manual não retém");
  await cancelLiveSubscriptions({ areaId: AREA, userId: U }, "member_removed");
  assert.equal((await get(emCurso.id)).transfer_status, "held", "período em curso retido");
  assert.equal((await get(encerrado.id)).transfer_status, "pending", "período já usado segue pagável");
  const b = await getCreatorPayoutBalance(CREATOR);
  const { data: payable } = await admin.from("membership_charges").select("id").eq("id", emCurso.id).eq("transfer_status", "pending");
  assert.equal(payable!.length, 0);
  assert.ok(b.membershipCount >= 1);
});

test("tirar do ar retém, republicar libera só a retenção por área fora do ar", async () => {
  const { cancelLiveSubscriptions, releaseChargesHeldForUnpublish } = await import("@/lib/member-subscriptions/cancel-server");
  const now = Date.now();
  const futuro = { period_start: new Date(now - 5 * DAY).toISOString(), period_end: new Date(now + 300 * DAY).toISOString() };
  const removido = await charge(futuro);
  await cancelLiveSubscriptions({ areaId: AREA, userId: U }, "member_removed");
  const emArea = await charge(futuro);
  await cancelLiveSubscriptions({ areaId: AREA }, "area_unpublished");
  assert.equal((await get(emArea.id)).transfer_status, "held");
  const n = await releaseChargesHeldForUnpublish(AREA);
  assert.ok(n >= 1);
  assert.equal((await get(emArea.id)).transfer_status, "pending", "volta ao ar: liberado");
  assert.equal((await get(removido.id)).transfer_status, "held", "membro removido segue retido");
});

test("republicar não libera período já encerrado nem membro removido com a área fora do ar", async () => {
  const { cancelLiveSubscriptions, releaseChargesHeldForUnpublish } = await import("@/lib/member-subscriptions/cancel-server");
  const now = Date.now();
  const curto = await charge({ period_start: new Date(now - 5 * DAY).toISOString(), period_end: new Date(now + 300 * DAY).toISOString() });
  await cancelLiveSubscriptions({ areaId: AREA }, "area_unpublished");
  // O período "acabou" enquanto a área estava fora do ar.
  await admin.from("membership_charges").update({ period_end: new Date(now - DAY).toISOString(), period_start: new Date(now - 40 * DAY).toISOString() }).eq("id", curto.id);
  const removido = await charge({ period_start: new Date(now - 5 * DAY).toISOString(), period_end: new Date(now + 300 * DAY).toISOString() });
  await admin.from("membership_charges").update({ transfer_status: "held", hold_reason: "area_unpublished" }).eq("id", removido.id);
  await cancelLiveSubscriptions({ areaId: AREA, userId: U }, "member_removed");
  await releaseChargesHeldForUnpublish(AREA);
  assert.equal((await get(curto.id)).transfer_status, "held", "período encerrado fora do ar segue retido");
  const r = await admin.from("membership_charges").select("transfer_status, hold_reason").eq("id", removido.id).single();
  assert.deepEqual(r.data, { transfer_status: "held", hold_reason: "member_removed" });
});

test("saque e tirar do ar ao mesmo tempo: a cobrança paga no meio não é liberada de novo ao republicar", async () => {
  // Revisão de segurança: a retenção chegava com o Pix saindo; republicar
  // soltava a cobrança e o próximo saque pagava de novo.
  const { releaseChargesHeldForUnpublish } = await import("@/lib/member-subscriptions/cancel-server");
  const now = Date.now();
  const c = await charge({ period_start: new Date(now - 5 * DAY).toISOString(), period_end: new Date(now + 300 * DAY).toISOString() });
  pix.onSend = async () => {
    await admin.from("membership_charges").update({ transfer_status: "held", hold_reason: "area_unpublished" }).eq("id", c.id);
  };
  const r = await withdrawCreatorPayout(CREATOR);
  assert.equal(r.ok, true, r.error);
  const during = await get(c.id);
  assert.equal(during.transfer_status, "held");
  assert.match(during.abacate_transfer_id!, /^tran_fake_/, "transferência gravada na retida");
  await releaseChargesHeldForUnpublish(AREA);
  assert.equal((await get(c.id)).transfer_status, "held", "republicar não libera o que já foi pago");
  const sentBefore = pix.sent.length;
  const again = await withdrawCreatorPayout(CREATOR);
  assert.equal(pix.sent.length, sentBefore, "nenhum Pix novo");
  void again;
});

test("remover membro falha na AbacatePay: retenção desfeita (membro segue pagando e com acesso)", async () => {
  // Revisão: a retenção ficava para sempre quando o cancelamento falhava.
  const { cancelLiveSubscriptions } = await import("@/lib/member-subscriptions/cancel-server");
  const now = Date.now();
  const c = await charge({ period_start: new Date(now - 5 * DAY).toISOString(), period_end: new Date(now + 300 * DAY).toISOString() });
  await admin.from("member_subscriptions").update({ status: "ativa", canceled_at: null, canceled_by: null, abacate_subscription_id: SUBS, current_period_end: new Date(now + 300 * DAY).toISOString() }).eq("id", ROW);
  fake.subscription = { id: SUBS, status: "active", method: "card", amountCents: 1990, currentPeriodEnd: "2027-12-30" };
  fake.cancelFails = true;
  try {
    await assert.rejects(() => cancelLiveSubscriptions({ areaId: AREA, userId: U }, "member_removed"), /AbacatePay fora/);
  } finally {
    fake.cancelFails = false;
  }
  const after = await get(c.id);
  assert.equal(after.transfer_status, "pending", "repasse volta a ser pagável");
  await admin.from("member_subscriptions").update({ status: "expirada", abacate_subscription_id: null }).eq("id", ROW);
});

test("cobrança sem fim de período: retida ao tirar do ar e liberada ao republicar (mesma regra)", async () => {
  const { cancelLiveSubscriptions, releaseChargesHeldForUnpublish } = await import("@/lib/member-subscriptions/cancel-server");
  const c = await charge({ period_start: null, period_end: null });
  await cancelLiveSubscriptions({ areaId: AREA }, "area_unpublished");
  assert.equal((await get(c.id)).transfer_status, "held");
  await releaseChargesHeldForUnpublish(AREA);
  assert.equal((await get(c.id)).transfer_status, "pending");
});

test("cobrança com Pix registrado nunca entra no saque de novo, mesmo pendente", async () => {
  // Revisão: entre marcar e gravar o Pix, a cobrança podia voltar a pendente
  // (retenção desfeita) com a transferência gravada; o próximo saque pagava de novo.
  const c = await charge({ abacate_transfer_id: "tran_ja_pago" });
  const b = await getCreatorPayoutBalance(CREATOR);
  const sentBefore = pix.sent.length;
  const r = await withdrawCreatorPayout(CREATOR);
  assert.equal(pix.sent.length - sentBefore, r.ok ? 1 : 0);
  assert.equal((await get(c.id)).transfer_status, "pending", "não foi incluída no saque");
  void b;
});

test("remoção que falha devolve as retenções já existentes ao motivo original", async () => {
  const { cancelLiveSubscriptions } = await import("@/lib/member-subscriptions/cancel-server");
  const now = Date.now();
  const c = await charge({ period_start: new Date(now - 5 * DAY).toISOString(), period_end: new Date(now + 300 * DAY).toISOString(), transfer_status: "held", hold_reason: "area_unpublished" });
  await admin.from("member_subscriptions").update({ status: "ativa", canceled_at: null, canceled_by: null, abacate_subscription_id: SUBS, current_period_end: new Date(now + 300 * DAY).toISOString() }).eq("id", ROW);
  fake.subscription = { id: SUBS, status: "active", method: "card", amountCents: 1990, currentPeriodEnd: "2027-12-30" };
  fake.cancelFails = true;
  try {
    await assert.rejects(() => cancelLiveSubscriptions({ areaId: AREA, userId: U }, "member_removed"), /AbacatePay fora/);
  } finally {
    fake.cancelFails = false;
  }
  const { data } = await admin.from("membership_charges").select("transfer_status, hold_reason").eq("id", c.id).single();
  assert.deepEqual(data, { transfer_status: "held", hold_reason: "area_unpublished" });
  await admin.from("member_subscriptions").update({ status: "expirada", abacate_subscription_id: null }).eq("id", ROW);
});

test("remoção que falha com a área fora do ar: retenção fica como área fora do ar (nada sai sem acesso)", async () => {
  const { cancelLiveSubscriptions } = await import("@/lib/member-subscriptions/cancel-server");
  const now = Date.now();
  const c = await charge({ period_start: new Date(now - 5 * DAY).toISOString(), period_end: new Date(now + 300 * DAY).toISOString() });
  await admin.from("member_subscriptions").update({ status: "ativa", canceled_at: null, canceled_by: null, abacate_subscription_id: SUBS, current_period_end: new Date(now + 300 * DAY).toISOString() }).eq("id", ROW);
  fake.subscription = { id: SUBS, status: "active", method: "card", amountCents: 1990, currentPeriodEnd: "2027-12-30" };
  await admin.from("member_areas").update({ status: "draft" }).eq("id", AREA);
  fake.cancelFails = true;
  try {
    await assert.rejects(() => cancelLiveSubscriptions({ areaId: AREA, userId: U }, "member_removed"), /AbacatePay fora/);
  } finally {
    fake.cancelFails = false;
    await admin.from("member_areas").update({ status: "active" }).eq("id", AREA);
  }
  const { data } = await admin.from("membership_charges").select("transfer_status, hold_reason").eq("id", c.id).single();
  assert.deepEqual(data, { transfer_status: "held", hold_reason: "area_unpublished" });
  await admin.from("member_subscriptions").update({ status: "expirada", abacate_subscription_id: null }).eq("id", ROW);
});

test("renovação processada depois do corte pelo criador: repasse retido", async () => {
  await rowCancelledWithMembership();
  await admin.from("member_subscriptions").update({ canceled_by: "criador", current_period_end: new Date(Date.now() + 2 * DAY).toISOString() }).eq("id", ROW);
  fake.subscription = { id: SUBS, status: "cancelled", method: "card", amountCents: 1990, currentPeriodEnd: new Date(Date.now() + 32 * DAY).toISOString().slice(0, 10) };
  const pid = `card_${tag}_tardia`;
  await handleSubscriptionEvent({ eventId: "log_fake07d_tardia", type: "renewed", devMode: true, subscriptionId: SUBS, subscriptionStatus: "cancelled",
    checkoutExternalId: ROW, metadata: {}, payment: { id: pid, amountCents: 1990, feeCents: 130, method: "card", status: "APPROVED", createdAt: new Date() } } as any);
  const { data: c } = await admin.from("membership_charges").select("transfer_status, hold_reason").eq("abacate_payment_id", pid).single();
  assert.deepEqual(c, { transfer_status: "held", hold_reason: "charged_after_cancel" });
});

// ── Repasse pró-rata do plano anual (migration 20270104) ──────────────────

/** Cobrança anual: a assinatura do teste passa a anual só para criar as parcelas. */
let yearlyProductId: string | null = null;
async function annualCharge(paidDaysAgo: number, fields: Record<string, unknown> = {}) {
  // O gatilho de consistência exige o produto do mesmo intervalo.
  if (!yearlyProductId) {
    const { data, error } = await admin.from("member_plan_products")
      .insert({ plan_id: PLAN, interval: "year", price_cents: 19900, abacate_product_id: `prod_ano_${tag}` })
      .select("id").single();
    if (error) throw new Error(error.message);
    yearlyProductId = data!.id as string;
  }
  const { data: original } = await admin.from("member_subscriptions").select("product_id").eq("id", ROW).single();
  const { error: toYear } = await admin.from("member_subscriptions").update({ interval: "year", product_id: yearlyProductId }).eq("id", ROW);
  if (toYear) throw new Error(toYear.message);
  try {
    const paid = new Date(Date.now() - paidDaysAgo * DAY);
    return await charge({
      amount_cents: 19900, gateway_fee_cents: 900, platform_fee_cents: 400, creator_net_cents: 18600,
      paid_at: paid.toISOString(), funds_available_at: new Date(paid.getTime() + 30 * DAY).toISOString(),
      period_start: paid.toISOString(), period_end: new Date(paid.getTime() + 365 * DAY).toISOString(),
      ...fields,
    });
  } finally {
    await admin.from("member_subscriptions").update({ interval: "month", product_id: original!.product_id }).eq("id", ROW);
  }
}
const parcels = async (chargeId: string) =>
  (await admin.from("membership_charge_parcels").select("seq, amount_cents, available_at, transfer_status, abacate_transfer_id").eq("charge_id", chargeId).order("seq")).data!;
/** Esvazia o saldo do criador antes do cenário (outros testes deixam itens pagáveis). */
async function drain() {
  await withdrawCreatorPayout(CREATOR);
}
async function captureAlerts(fn: () => Promise<unknown>): Promise<string[]> {
  const original = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => {
    lines.push(args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" "));
  };
  try {
    await fn();
  } finally {
    console.error = original;
  }
  return lines.filter((line) => line.includes("ALERTA"));
}

test("anual: 12 parcelas que somam a parte do criador, uma por mês a partir do D+30", async () => {
  // Bug: o ano inteiro ia para o criador no D+30; um corte depois não tinha o que reter.
  const c = await annualCharge(1);
  const list = await parcels(c.id);
  assert.equal(list.length, 12);
  assert.equal(list.reduce((sum, p) => sum + p.amount_cents, 0), 18600);
  assert.deepEqual(list.map((p) => p.amount_cents), Array(12).fill(1550));
  const { data: row } = await admin.from("membership_charges").select("funds_available_at").eq("id", c.id).single();
  const first = new Date(list[0]!.available_at);
  assert.equal(first.getTime(), new Date(row!.funds_available_at).getTime(), "a primeira no D+30");
  const last = new Date(list[11]!.available_at);
  const expected = new Date(first);
  expected.setUTCMonth(expected.getUTCMonth() + 11);
  assert.ok(Math.abs(last.getTime() - expected.getTime()) < 3 * DAY, "a última 11 meses depois");
  // Mensal segue com uma parcela só.
  const m = await charge({ funds_available_at: new Date(Date.now() + 29 * DAY).toISOString(), paid_at: new Date(Date.now() - DAY).toISOString() });
  assert.equal((await parcels(m.id)).length, 1);
  await admin.from("membership_charges").delete().in("id", [c.id, m.id]);
});

test("anual: o saque leva só os meses já liberados; o resto aparece aguardando", async () => {
  await drain();
  const c = await annualCharge(100); // D+30 há 70 dias: 3 parcelas liberadas
  const before = await getCreatorPayoutBalance(CREATOR);
  assert.equal(before.membershipCount, 3);
  assert.equal(before.awaitingReleaseCents >= 9 * 1550, true);
  const r = await withdrawCreatorPayout(CREATOR);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.membershipCount, 3);
  const list = await parcels(c.id);
  assert.equal(list.filter((p) => p.transfer_status === "sent").length, 3);
  assert.ok(list.slice(0, 3).every((p) => p.abacate_transfer_id === r.abacateTransferId));
  const row = await get(c.id);
  assert.deepEqual([row.transfer_status, row.abacate_transfer_id], ["pending", null], "a cobrança segue aberta");
  const again = await withdrawCreatorPayout(CREATOR);
  assert.equal(again.ok, false, "nada mais liberado agora");

  // Os meses seguintes chegam: só as parcelas novas saem; na última, a cobrança vira sent.
  const paid = new Date(Date.now() - 400 * DAY);
  await admin.from("membership_charges").update({ paid_at: paid.toISOString(), funds_available_at: new Date(paid.getTime() + 30 * DAY).toISOString() }).eq("id", c.id);
  const rest = await withdrawCreatorPayout(CREATOR);
  assert.equal(rest.ok, true, rest.error);
  assert.equal(rest.membershipCount, 9);
  const done = await parcels(c.id);
  assert.ok(done.every((p) => p.transfer_status === "sent"));
  assert.ok(done.slice(0, 3).every((p) => p.abacate_transfer_id === r.abacateTransferId), "as já pagas não mudam");
  const final = await get(c.id);
  assert.deepEqual([final.transfer_status, final.abacate_transfer_id], ["sent", rest.abacateTransferId]);
});

test("anual: criador remove o membro no meio do ano; as parcelas que restam não saem", async () => {
  const { cancelLiveSubscriptions } = await import("@/lib/member-subscriptions/cancel-server");
  await drain();
  const c = await annualCharge(100);
  const first = await withdrawCreatorPayout(CREATOR);
  assert.equal(first.membershipCount, 3);
  await cancelLiveSubscriptions({ areaId: AREA, userId: U }, "member_removed");
  assert.equal((await get(c.id)).transfer_status, "held");
  // Mesmo com o resto do ano liberado, nada sai enquanto retida.
  const paid = new Date(Date.now() - 400 * DAY);
  await admin.from("membership_charges").update({ paid_at: paid.toISOString(), funds_available_at: new Date(paid.getTime() + 30 * DAY).toISOString() }).eq("id", c.id);
  const b = await getCreatorPayoutBalance(CREATOR);
  assert.equal(b.membershipCount, 0);
  assert.equal((await parcels(c.id)).filter((p) => p.transfer_status === "sent").length, 3);
  await admin.from("membership_charges").update({ transfer_status: "cancelled", hold_reason: null }).eq("id", c.id);
});

test("anual: estorno depois de parcelas repassadas para o resto e alerta o valor já enviado", async () => {
  await drain();
  await rowCancelledWithMembership();
  const c = await annualCharge(100);
  const first = await withdrawCreatorPayout(CREATOR);
  assert.equal(first.membershipCount, 3);
  const alerts = await captureAlerts(() =>
    processAbacatePayEvent({ id: `log_fake_annual_ref_${tag}`, event: "checkout.refunded", data: { checkout: { id: BILL, externalId: ROW, frequency: "SUBSCRIPTION" }, payment: { id: c.abacate_payment_id } } } as any)
  );
  const row = await get(c.id);
  assert.deepEqual([row.status, row.transfer_status], ["refunded", "refunded"]);
  assert.ok(alerts.some((line) => line.includes("parte do repasse já enviada") && line.includes(String(3 * 1550))), alerts.join("\n"));
  const paid = new Date(Date.now() - 400 * DAY);
  await admin.from("membership_charges").update({ paid_at: paid.toISOString(), funds_available_at: new Date(paid.getTime() + 30 * DAY).toISOString() }).eq("id", c.id);
  assert.equal((await getCreatorPayoutBalance(CREATOR)).membershipCount, 0, "o resto do ano não sai");
});

test("parcela com Pix registrado nunca entra no saque de novo", async () => {
  // Defesa: a trava contra pagar duas vezes passou a ser por parcela.
  await drain();
  const c = await annualCharge(100);
  await admin.from("membership_charge_parcels").update({ abacate_transfer_id: "tran_fake_manual" }).eq("charge_id", c.id).eq("seq", 1);
  const b = await getCreatorPayoutBalance(CREATOR);
  assert.equal(b.membershipCount, 2, "só as duas sem Pix");
  await drain();
  await admin.from("membership_charges").update({ transfer_status: "cancelled" }).eq("id", c.id);
});

test("checkout.completed de assinatura continua ignorado", async () => {
  await processAbacatePayEvent({ id: "log_fake07d_cc", event: "checkout.completed", data: { checkout: { id: "bill_x", externalId: ROW, frequency: "SUBSCRIPTION" } } } as any);
});


after(async () => {
  await fx.cleanup();
});
