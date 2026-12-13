// Regressões dos eventos de assinatura e do cron (07b/07c): ativação
// idempotente, duplicata, falha de cobrança, cancelamentos pelo provedor e
// pelo criador, conciliação. Banco de teste + AbacatePay falsa.
// Rodar: ver apps/web/tests/README.md.
import "../harness/env.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createFixture } from "../harness/fixtures.ts";

const { fake } = (await import("@vippin/supabase/factories/payment-factory")) as never as {
  fake: Record<string, any>;
};
const { syncMemberSubscription, handleSubscriptionEvent } = await import("@/lib/member-subscriptions/sync-server");
const { reactivateAreaMember } = await import("@/lib/member-area/members-server");
const { reconcileMemberSubscriptions } = await import("@/lib/member-subscriptions/reconcile-server");
const { createSupabaseAdminClient } = await import("@vippin/supabase/client/admin");
assert.ok(fake, "rode com VIPPIN_FAKE_GATEWAY=1 (AbacatePay falsa)");

const fx = await createFixture();
const admin = createSupabaseAdminClient();
const DAY = 86400000;
const SUBS = `subs_ev_${fx.tag}`;
const OTHER_SUBS = `subs_ev2_${fx.tag}`;
const provider = (end: string, id = SUBS, status = "active") => ({
  id,
  status,
  method: "card",
  amountCents: 1990,
  currentPeriodEnd: end,
  customerId: "cust_fake",
});
const isoDay = (ms: number) => new Date(Date.now() + ms).toISOString().slice(0, 10);
let paymentSeq = 0;
const payment = () => ({
  id: `card_ev_${fx.tag}_${++paymentSeq}`,
  amountCents: 1990,
  feeCents: 130,
  method: "card",
  status: "APPROVED",
  createdAt: new Date(),
});
const event = (type: string, extra: Record<string, unknown> = {}, row = fx.rowId, subs = SUBS) =>
  ({
    eventId: `log_ev_${type}_${++paymentSeq}`,
    type,
    devMode: true,
    subscriptionId: subs,
    subscriptionStatus: "active",
    checkoutExternalId: row,
    metadata: {},
    ...extra,
  }) as never;

async function setRow(id: string, fields: Record<string, unknown>) {
  await admin
    .from("member_subscriptions")
    .update({ canceled_at: null, canceled_by: null, cancel_reason: null, abacate_subscription_id: null, membership_id: null, ...fields })
    .eq("id", id);
}
async function setMembership(fields: Record<string, unknown> | null) {
  await admin.from("memberships").delete().eq("area_id", fx.areaId).eq("user_id", fx.memberId);
  if (!fields) return null;
  const { data } = await admin
    .from("memberships")
    .insert({ area_id: fx.areaId, user_id: fx.memberId, plan_id: fx.planId, ...fields })
    .select("id")
    .single();
  return data!.id as string;
}
const row = async (id = fx.rowId) =>
  (await admin.from("member_subscriptions").select("status, canceled_by, current_period_end").eq("id", id).single()).data!;
const membership = async () =>
  (await admin.from("memberships").select("id, status, source, active_until").eq("area_id", fx.areaId).eq("user_id", fx.memberId).maybeSingle()).data;
const notes = async (userId: string, type: string) =>
  (await admin.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("type", type)).count ?? 0;
async function reset() {
  await setMembership(null);
  await setRow(fx.rowId, { status: "expirada" });
  await setRow(fx.otherRowId, { status: "expirada" });
  fake.subscription = null;
}

test("ativação: webhook e polling juntos ativam uma vez, uma cobrança, um aviso", async () => {
  await reset();
  await setRow(fx.rowId, { status: "pendente" });
  fake.subscription = provider(isoDay(30 * DAY));
  const before = await notes(fx.memberId, "membership_subscribed");
  const pay = payment();
  const results = await Promise.all([
    syncMemberSubscription(fx.rowId, event("completed", { payment: pay })),
    syncMemberSubscription(fx.rowId),
  ]);
  assert.equal(results.filter((r) => r.activated).length, 1, "ativou uma vez");
  await syncMemberSubscription(fx.rowId, event("completed", { payment: pay }));
  const { count } = await admin.from("membership_charges").select("id", { count: "exact", head: true }).eq("abacate_payment_id", pay.id);
  assert.equal(count, 1, "uma cobrança");
  assert.equal((await notes(fx.memberId, "membership_subscribed")) - before, 1, "um aviso");
  assert.equal((await membership())!.status, "ativa");
});

test("checkout antigo pago com outra assinatura ativa: polling espera; webhook registra, cancela e não mexe no acesso", async () => {
  await reset();
  const end = new Date(Date.now() + 20 * DAY).toISOString();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: end });
  await setRow(fx.otherRowId, { status: "ativa", abacate_subscription_id: OTHER_SUBS, membership_id: mid, current_period_end: end });
  await setRow(fx.rowId, { status: "expirada" });
  fake.subscription = provider(isoDay(30 * DAY));
  fake.calls.length = 0;
  const polled = await syncMemberSubscription(fx.rowId);
  assert.equal(polled.status, "expirada", "sem o pagamento, espera o webhook");
  assert.equal(fake.calls.length, 0);
  const pay = payment();
  const settled = await syncMemberSubscription(fx.rowId, event("completed", { payment: pay }));
  assert.deepEqual(settled, { status: "cancelada", activated: false, chargeRecorded: true });
  assert.ok(fake.calls.includes(`cancel:${SUBS}`), "duplicata cancelada no provedor");
  const m = await membership();
  assert.equal(new Date(m!.active_until).toISOString(), end, "acesso da original intocado");
  assert.equal((await row(fx.otherRowId)).status, "ativa", "original segue ativa");
  const { data: charge } = await admin.from("membership_charges").select("transfer_status, hold_reason").eq("abacate_payment_id", pay.id).single();
  assert.deepEqual(charge, { transfer_status: "held", hold_reason: "not_activated" });
});

test("falha de cobrança: em atraso com carência, aviso uma vez; falha de ciclo já renovado é ignorada", async () => {
  await reset();
  const end = new Date(Date.now() + DAY);
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: end.toISOString() });
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: end.toISOString() });
  fake.subscription = provider(isoDay(DAY));
  const before = await notes(fx.memberId, "membership_payment_failed");
  await handleSubscriptionEvent(event("payment_failed"));
  await handleSubscriptionEvent(event("payment_failed"));
  assert.equal((await row()).status, "inadimplente");
  const m = await membership();
  assert.equal(m!.status, "inadimplente");
  assert.ok(new Date(m!.active_until).getTime() > end.getTime() + 7 * DAY, "carência além do período");
  assert.equal((await notes(fx.memberId, "membership_payment_failed")) - before, 1, "um aviso");

  // Fora de ordem: período pago longe (já renovou).
  const far = new Date(Date.now() + 25 * DAY).toISOString();
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: far });
  await handleSubscriptionEvent(event("payment_failed"));
  assert.equal((await row()).status, "ativa");
});

test("cancelada pelo provedor: reembolso corta na hora; tentativas esgotadas com período vencido expiram", async () => {
  await reset();
  const end = new Date(Date.now() + 20 * DAY).toISOString();
  let mid = await setMembership({ status: "ativa", source: "subscription", active_until: end });
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: end });
  fake.subscription = provider(isoDay(20 * DAY), SUBS, "cancelled");
  await handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" }));
  assert.deepEqual([(await row()).status, (await row()).canceled_by], ["cancelada", "membro"]);
  assert.equal((await membership())!.status, "cancelada");

  // Período da AbacatePay é de um ciclo nunca pago: vale o último pago.
  const past = new Date(Date.now() - 3 * DAY).toISOString();
  mid = await setMembership({ status: "inadimplente", source: "subscription", active_until: new Date(Date.now() + 5 * DAY).toISOString() });
  await setRow(fx.rowId, { status: "inadimplente", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: past });
  fake.subscription = provider(isoDay(30 * DAY), SUBS, "cancelled");
  await handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "max_payment_retries_exceeded" }));
  assert.equal((await row()).canceled_by, "abacatepay");
  assert.equal((await membership())!.status, "expirada");
});

test("devolver acesso manual cancela a assinatura viva do membro", async () => {
  await reset();
  const mid = await setMembership({ status: "expirada", source: "subscription", active_until: new Date(Date.now() - DAY).toISOString() });
  await setRow(fx.rowId, { status: "inadimplente", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: new Date(Date.now() - 2 * DAY).toISOString() });
  fake.subscription = provider(isoDay(DAY));
  fake.calls.length = 0;
  await reactivateAreaMember({ id: fx.areaId, creatorId: fx.creatorId }, mid!);
  assert.ok(fake.calls.includes(`cancel:${SUBS}`));
  assert.deepEqual([(await row()).status, (await row()).canceled_by], ["cancelada", "criador"]);
  const m = await membership();
  assert.deepEqual([m!.status, m!.source, m!.active_until], ["ativa", "manual", null]);
});

test("cron: checkout abandonado expira; área fora do ar cancela; membership vencida expira com aviso uma vez", async () => {
  await reset();
  await setRow(fx.rowId, { status: "pendente", abacate_checkout_id: `bill_ev_${fx.tag}` });
  await admin.from("member_subscriptions").update({ created_at: new Date(Date.now() - 2 * DAY).toISOString() }).eq("id", fx.rowId);
  fake.subscription = null;
  const first = await reconcileMemberSubscriptions({ areaId: fx.areaId });
  assert.equal(first.pendingExpired, 1, JSON.stringify(first));
  assert.equal((await row()).status, "expirada");

  const end = new Date(Date.now() + 9 * DAY).toISOString();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: end });
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: end });
  fake.subscription = provider(isoDay(9 * DAY));
  await admin.from("member_areas").update({ status: "draft" }).eq("id", fx.areaId);
  try {
    await admin.from("memberships").update({ active_until: new Date(Date.now() - 60000).toISOString() }).eq("id", mid);
    const before = await notes(fx.memberId, "membership_expired");
    const second = await reconcileMemberSubscriptions({ areaId: fx.areaId });
    assert.equal(second.unpublishedCanceled, 1, JSON.stringify(second));
    assert.equal((await row()).canceled_by, "sistema");
    assert.equal((await membership())!.status, "expirada");
    assert.equal((await notes(fx.memberId, "membership_expired")) - before, 1);
    const third = await reconcileMemberSubscriptions({ areaId: fx.areaId });
    assert.equal(third.membershipsExpired, 0, "aviso não repete");
  } finally {
    await admin.from("member_areas").update({ status: "active" }).eq("id", fx.areaId);
  }
});

test("cron: evento preso na caixa de entrada é reprocessado; reserva em curso é respeitada", async () => {
  // Sem escopo: a caixa de entrada não tem área. Usa só eventos deste teste.
  const stale = `log_ev_stale_${fx.tag}`;
  const fresh = `log_ev_fresh_${fx.tag}`;
  await admin.from("payment_webhook_events").insert([
    { id: stale, event: "payout.completed", payload: { id: stale, event: "payout.completed", data: {} }, processing_started_at: new Date(Date.now() - 10 * 60000).toISOString(), attempts: 1 },
    { id: fresh, event: "payout.completed", payload: { id: fresh, event: "payout.completed", data: {} }, processing_started_at: new Date().toISOString(), attempts: 1 },
  ]);
  try {
    const { processAbacatePayEvent } = await import("@/lib/payments/abacatepay-events");
    // Mesmo caminho do cron, só para estes dois eventos.
    const { data: claims } = await admin.rpc("claim_payment_webhook_event", { p_id: stale, p_event: "payout.completed", p_payload: null, p_lease_seconds: 90 });
    assert.equal((claims as { claimed: boolean }[])[0]!.claimed, true, "reserva vencida é retomada");
    await processAbacatePayEvent({ id: stale, event: "payout.completed", data: {} } as never);
    const { data: freshClaim } = await admin.rpc("claim_payment_webhook_event", { p_id: fresh, p_event: "payout.completed", p_payload: null, p_lease_seconds: 90 });
    assert.equal((freshClaim as { claimed: boolean }[])[0]!.claimed, false, "reserva em curso não é tomada");
  } finally {
    await admin.from("payment_webhook_events").delete().in("id", [stale, fresh]);
  }
});

test("cancelada aqui e ainda ativa na AbacatePay: renovação registrada retida e cancelamento refeito", async () => {
  // Bug: a função morria entre gravar o cancelamento e chamar a API; o
  // membro seguia cobrado sem acesso e nada corrigia.
  await reset();
  await setRow(fx.rowId, {
    status: "cancelada",
    canceled_at: new Date().toISOString(),
    canceled_by: "membro",
    abacate_subscription_id: SUBS,
    current_period_end: new Date(Date.now() + 2 * DAY).toISOString(),
  });
  fake.subscription = provider(isoDay(32 * DAY));
  fake.calls.length = 0;
  const pay = payment();
  const result = await handleSubscriptionEvent(event("renewed", { payment: pay }));
  void result;
  assert.ok(fake.calls.includes(`cancel:${SUBS}`), "cancelou de novo na AbacatePay");
  const { data: charge } = await admin.from("membership_charges").select("transfer_status, hold_reason").eq("abacate_payment_id", pay.id).single();
  assert.deepEqual(charge, { transfer_status: "held", hold_reason: "charged_after_cancel" });

  // O cron também acha: cancelada há pouco e viva lá.
  await setRow(fx.rowId, {
    status: "cancelada",
    canceled_at: new Date().toISOString(),
    canceled_by: "criador",
    abacate_subscription_id: SUBS,
    current_period_end: new Date(Date.now() + 2 * DAY).toISOString(),
  });
  fake.subscription = provider(isoDay(2 * DAY));
  fake.calls.length = 0;
  await reconcileMemberSubscriptions({ areaId: fx.areaId });
  assert.ok(fake.calls.includes(`cancel:${SUBS}`), "cron refez o cancelamento");
});

test("cron: rodízio das assinaturas relidas (as mais antigas na releitura vêm primeiro)", async () => {
  // Bug: o lote ordenado só pela data repetia sempre as mesmas 50.
  await reset();
  const due = new Date(Date.now() + 3600000).toISOString();
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, current_period_end: due });
  await setRow(fx.otherRowId, { status: "expirada" });
  await admin.from("member_subscriptions").update({ last_reconciled_at: null }).eq("id", fx.rowId);
  fake.subscription = provider(isoDay(0));
  const before = Date.now();
  await reconcileMemberSubscriptions({ areaId: fx.areaId });
  const { data } = await admin.from("member_subscriptions").select("last_reconciled_at").eq("id", fx.rowId).single();
  assert.ok(data!.last_reconciled_at && new Date(data!.last_reconciled_at).getTime() >= before - 1000, "marcou a releitura");
});

after(async () => {
  await fx.cleanup();
});
