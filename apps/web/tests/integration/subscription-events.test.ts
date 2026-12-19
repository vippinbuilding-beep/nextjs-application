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
  (await admin.from("member_subscriptions").select("status, canceled_by, current_period_end, abacate_customer_id").eq("id", id).single()).data!;
const membership = async () =>
  (await admin.from("memberships").select("id, status, source, active_until").eq("area_id", fx.areaId).eq("user_id", fx.memberId).maybeSingle()).data;
const notes = async (userId: string, type: string) =>
  (await admin.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("type", type)).count ?? 0;
/** A anterior foi criada antes da seguinte (como na vida real). */
async function orderCreation(earlierId: string, laterId: string) {
  await admin.from("member_subscriptions").update({ created_at: new Date(Date.now() - 2 * DAY).toISOString() }).eq("id", earlierId);
  await admin.from("member_subscriptions").update({ created_at: new Date().toISOString() }).eq("id", laterId);
}

async function reset() {
  await setMembership(null);
  await setRow(fx.rowId, { status: "expirada" });
  await setRow(fx.otherRowId, { status: "expirada" });
  fake.subscription = null;
}

test("sync preserves the checkout customer when the provider omits it", async () => {
  // Bug: a missing provider customer disabled the billing portal.
  await reset();
  await setRow(fx.rowId, { status: "pendente", abacate_customer_id: "cust_original" });
  fake.subscription = { ...provider(isoDay(30 * DAY)), customerId: undefined };
  await syncMemberSubscription(fx.rowId, event("completed", { payment: payment() }));
  assert.equal((await row()).abacate_customer_id, "cust_original");
});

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

test("cobrança depois do nosso cancelamento: o acesso soma os dias trazidos", async () => {
  // Revisão: o acesso ia só até o fim do período da AbacatePay, sem os dias
  // trazidos da assinatura anterior.
  await reset();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 12 * DAY).toISOString() });
  await setRow(fx.rowId, {
    status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro",
    abacate_subscription_id: SUBS, current_period_end: new Date(Date.now() + 2 * DAY).toISOString(),
    membership_id: mid, carried_over_seconds: 10 * 86400,
  });
  // A renovação cobrada pouco antes do cancelamento chega junto do aviso de
  // cancelamento (o membro cancelou aqui).
  fake.subscription = provider(isoDay(32 * DAY), SUBS, "cancelled");
  await handleSubscriptionEvent(event("cancelled", { payment: payment(), subscriptionStatus: "cancelled", cancelledDueTo: "Cancelada pelo cliente" }));
  const m = await membership();
  assert.ok(new Date(m!.active_until).getTime() > Date.now() + 41 * DAY, "32 dias pagos + 10 trazidos");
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

test("tirar do ar com muitas assinaturas: todas canceladas (em lotes), um aviso cada", async () => {
  // Revisão: uma por vez estourava o tempo da requisição em área grande.
  const { cancelLiveSubscriptions } = await import("@/lib/member-subscriptions/cancel-server");
  await reset();
  const { data: product } = await admin.from("member_plan_products").select("id").eq("plan_id", fx.planId).eq("interval", "month").is("archived_at", null).single();
  const extra: string[] = [];
  try {
    for (let i = 0; i < 7; i += 1) {
      const { data: user } = await admin.auth.admin.createUser({ email: `lote-${i}-${fx.tag}@teste.vippin`, email_confirm: true });
      extra.push(user.user!.id);
      await admin.from("profiles").upsert({ id: user.user!.id, email: `lote-${i}-${fx.tag}@teste.vippin`, role: "consumer", consumer_name: "Lote" }, { onConflict: "id" });
      await admin.from("member_subscriptions").insert({
        area_id: fx.areaId, plan_id: fx.planId, product_id: product!.id, user_id: user.user!.id, creator_id: fx.creatorId,
        interval: "month", amount_cents: 1990, status: "ativa", abacate_subscription_id: `subs_lote_${i}_${fx.tag}`,
        current_period_end: new Date(Date.now() + 20 * DAY).toISOString(),
      });
    }
    fake.calls.length = 0;
    const canceled = await cancelLiveSubscriptions({ areaId: fx.areaId }, "area_unpublished");
    assert.equal(canceled, 7);
    assert.equal(fake.calls.filter((c: string) => c.startsWith("cancel:subs_lote_")).length, 7);
    const { count } = await admin.from("notifications").select("id", { count: "exact", head: true }).in("user_id", extra).eq("type", "membership_canceled");
    assert.equal(count, 7, "um aviso por assinante");
  } finally {
    for (const id of extra) await admin.auth.admin.deleteUser(id);
  }
});

test("assinar de novo antes do fim: dias pagos somam e não se perdem na renovação nem no cancelamento", async () => {
  // Revisão: quem cancelava e assinava de novo pagava duas vezes pelos dias
  // que já tinha; e, somados, eles sumiam se a assinatura nova caísse.
  await reset();
  const remaining = 20 * DAY;
  await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + remaining).toISOString() });
  await setRow(fx.otherRowId, {
    status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro",
    abacate_subscription_id: OTHER_SUBS, current_period_end: new Date(Date.now() + remaining).toISOString(),
  });
  await setRow(fx.rowId, { status: "pendente" });
  const newEnd = isoDay(30 * DAY);
  fake.subscription = provider(newEnd);
  await syncMemberSubscription(fx.rowId, event("completed", { payment: payment() }));
  const { data: r } = await admin.from("member_subscriptions").select("carried_over_seconds").eq("id", fx.rowId).single();
  assert.ok(Math.abs(r!.carried_over_seconds - remaining / 1000) < 120, "guardou os dias que faltavam");
  const paidEnd = new Date(`${newEnd}T23:59:59.999-03:00`).getTime();
  let m = await membership();
  assert.ok(Math.abs(new Date(m!.active_until).getTime() - (paidEnd + remaining)) < 120000, "acesso = período novo + dias que faltavam");

  // Renovação: o acesso continua período + dias trazidos.
  const renewedEnd = isoDay(60 * DAY);
  fake.subscription = provider(renewedEnd);
  await syncMemberSubscription(fx.rowId, event("renewed", { payment: payment() }));
  m = await membership();
  const renewedPaid = new Date(`${renewedEnd}T23:59:59.999-03:00`).getTime();
  assert.ok(Math.abs(new Date(m!.active_until).getTime() - (renewedPaid + remaining)) < 120000, "renovação mantém os dias trazidos");

  // Tentativas esgotadas com o período pago vencido: os dias trazidos seguem valendo.
  await admin.from("member_subscriptions").update({ status: "inadimplente", current_period_end: new Date(Date.now() - DAY).toISOString() }).eq("id", fx.rowId);
  fake.subscription = provider(isoDay(DAY), SUBS, "cancelled");
  await handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "max_payment_retries_exceeded" }));
  m = await membership();
  assert.equal(m!.status, "ativa", "ainda tem os dias trazidos");
  assert.ok(new Date(m!.active_until).getTime() > Date.now() + remaining - 2 * DAY);
});

test("dias trazidos: nunca a carência de quem estava em atraso", async () => {
  // Revisão: em atraso, cancelar mantinha a carência como 'ativa' e ela
  // virava dias pagos na assinatura nova.
  await reset();
  const periodEnd = new Date(Date.now() - DAY);
  await setMembership({ status: "ativa", source: "subscription", active_until: new Date(periodEnd.getTime() + 10 * DAY).toISOString() });
  await setRow(fx.otherRowId, {
    status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro",
    abacate_subscription_id: OTHER_SUBS, current_period_end: periodEnd.toISOString(),
  });
  await setRow(fx.rowId, { status: "pendente" });
  fake.subscription = provider(isoDay(30 * DAY));
  await syncMemberSubscription(fx.rowId, event("completed", { payment: payment() }));
  const { data: r } = await admin.from("member_subscriptions").select("carried_over_seconds").eq("id", fx.rowId).single();
  assert.equal(r!.carried_over_seconds, 0, "carência não é dia pago");
});

test("dias trazidos saem se a assinatura anterior for reembolsada", async () => {
  // Revisão: o dinheiro voltava e os dias continuavam na assinatura nova.
  await reset();
  await orderCreation(fx.otherRowId, fx.rowId);
  const remaining = 20 * DAY;
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + remaining).toISOString() });
  await setRow(fx.otherRowId, {
    status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro",
    abacate_subscription_id: OTHER_SUBS, current_period_end: new Date(Date.now() + remaining).toISOString(), membership_id: mid,
  });
  await setRow(fx.rowId, { status: "pendente" });
  const newEnd = isoDay(30 * DAY);
  fake.subscription = provider(newEnd);
  await syncMemberSubscription(fx.rowId, event("completed", { payment: payment() }));
  const { data: before } = await admin.from("member_subscriptions").select("carried_over_seconds").eq("id", fx.rowId).single();
  assert.ok(before!.carried_over_seconds > 0);

  // A anterior é reembolsada pelo portal (evento de cancelamento por reembolso).
  fake.subscription = provider(isoDay(remaining), OTHER_SUBS, "cancelled");
  await handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" }, fx.otherRowId, OTHER_SUBS));
  const { data: after } = await admin.from("member_subscriptions").select("carried_over_seconds").eq("id", fx.rowId).single();
  assert.equal(after!.carried_over_seconds, 0, "dias trazidos retirados");
  const m = await membership();
  const paidEnd = new Date(`${newEnd}T23:59:59.999-03:00`).getTime();
  assert.ok(Math.abs(new Date(m!.active_until).getTime() - paidEnd) < 120000, "acesso volta ao período da assinatura nova");
  assert.equal(m!.status, "ativa", "a nova segue pagando o acesso");
});

test("reembolso de uma assinatura cancelada não corta o período pago da outra (também cancelada)", async () => {
  // Revisão: com duas canceladas (A, depois B que trouxe dias de A), o
  // reembolso de A cortava na hora o acesso que B pagou.
  await reset();
  await orderCreation(fx.otherRowId, fx.rowId);
  const bEnd = new Date(Date.now() + 25 * DAY);
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(bEnd.getTime() + 10 * DAY).toISOString() });
  await setRow(fx.otherRowId, {
    status: "cancelada", canceled_at: new Date(Date.now() - DAY).toISOString(), canceled_by: "membro",
    abacate_subscription_id: OTHER_SUBS, current_period_end: new Date(Date.now() + 10 * DAY).toISOString(), membership_id: mid,
  });
  await setRow(fx.rowId, {
    status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro",
    abacate_subscription_id: SUBS, current_period_end: bEnd.toISOString(), membership_id: mid, carried_over_seconds: 10 * 86400,
  });
  // B tem a cobrança paga.
  const pay = payment();
  await admin.from("membership_charges").insert({
    subscription_id: fx.rowId, membership_id: mid, area_id: fx.areaId, creator_id: fx.creatorId, user_id: fx.memberId,
    abacate_payment_id: pay.id, payment_method: "card", amount_cents: 1990, gateway_fee_cents: 130, platform_fee_cents: 37, creator_net_cents: 1823,
    paid_at: new Date().toISOString(), funds_available_at: new Date(Date.now() + 30 * DAY).toISOString(),
  });
  fake.subscription = provider(isoDay(10 * DAY), OTHER_SUBS, "cancelled");
  await handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" }, fx.otherRowId, OTHER_SUBS));
  const m = await membership();
  assert.equal(m!.status, "ativa", "B segue pagando o acesso");
  assert.ok(Math.abs(new Date(m!.active_until).getTime() - bEnd.getTime()) < 120000, "acesso = período pago de B (sem os dias de A)");
  const { data: b } = await admin.from("member_subscriptions").select("carried_over_seconds").eq("id", fx.rowId).single();
  assert.equal(b!.carried_over_seconds, 0);
});

test("reembolso da assinatura nova não devolve o acesso que o criador cortou", async () => {
  // Revisão: removido pelo criador (A), assinou de novo (B), B reembolsada:
  // o recálculo trazia de volta o período de A.
  await reset();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 30 * DAY).toISOString() });
  await setRow(fx.otherRowId, {
    status: "cancelada", canceled_at: new Date(Date.now() - DAY).toISOString(), canceled_by: "criador",
    abacate_subscription_id: OTHER_SUBS, current_period_end: new Date(Date.now() + 20 * DAY).toISOString(), membership_id: mid,
  });
  const pay = payment();
  await admin.from("membership_charges").insert({
    subscription_id: fx.otherRowId, membership_id: mid, area_id: fx.areaId, creator_id: fx.creatorId, user_id: fx.memberId,
    abacate_payment_id: pay.id, payment_method: "card", amount_cents: 1990, gateway_fee_cents: 130, platform_fee_cents: 37, creator_net_cents: 1823,
    paid_at: new Date().toISOString(), funds_available_at: new Date(Date.now() + 30 * DAY).toISOString(), transfer_status: "held", hold_reason: "member_removed",
  });
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: new Date(Date.now() + 30 * DAY).toISOString() });
  fake.subscription = provider(isoDay(30 * DAY), SUBS, "cancelled");
  await handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" }));
  assert.equal((await membership())!.status, "cancelada", "acesso acaba: o período de A foi cortado pelo criador");
});

test("removido pelo criador não recupera o acesso assinando barato e pedindo reembolso", async () => {
  // Revisão de segurança: A cancelada pelo membro, criador remove, assina B,
  // reembolsa B: o recálculo trazia de volta o período de A.
  const { removeAreaMember } = await import("@/lib/member-area/members-server");
  await reset();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 300 * DAY).toISOString() });
  await setRow(fx.otherRowId, {
    status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro",
    abacate_subscription_id: OTHER_SUBS, current_period_end: new Date(Date.now() + 300 * DAY).toISOString(), membership_id: mid,
  });
  const pay = payment();
  await admin.from("membership_charges").insert({
    subscription_id: fx.otherRowId, membership_id: mid, area_id: fx.areaId, creator_id: fx.creatorId, user_id: fx.memberId,
    abacate_payment_id: pay.id, payment_method: "card", amount_cents: 1990, gateway_fee_cents: 130, platform_fee_cents: 37, creator_net_cents: 1823,
    paid_at: new Date().toISOString(), funds_available_at: new Date(Date.now() + 30 * DAY).toISOString(), transfer_status: "sent", abacate_transfer_id: "tran_old",
  });
  await removeAreaMember({ id: fx.areaId, creatorId: fx.creatorId }, mid!);
  assert.equal((await membership())!.status, "cancelada");
  // Assina B (barata) e ativa.
  await admin.from("member_subscriptions").update({ created_at: new Date(Date.now() + 1000).toISOString() }).eq("id", fx.rowId);
  await setRow(fx.rowId, { status: "pendente" });
  fake.subscription = provider(isoDay(30 * DAY));
  await syncMemberSubscription(fx.rowId, event("completed", { payment: payment() }));
  assert.equal((await membership())!.status, "ativa");
  // Reembolsa B.
  fake.subscription = provider(isoDay(30 * DAY), SUBS, "cancelled");
  await handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" }));
  assert.equal((await membership())!.status, "cancelada", "o período de A, cortado pelo criador, não volta");
});

test("reembolso de assinatura antiga não mexe nos dias trazidos de outra origem", async () => {
  // Revisão: zerava os dias trazidos de todas as assinaturas, não só os que vieram da reembolsada.
  await reset();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 40 * DAY).toISOString() });
  // X: antiga, período encerrado há meses.
  await setRow(fx.otherRowId, {
    status: "cancelada", canceled_at: new Date(Date.now() - 120 * DAY).toISOString(), canceled_by: "membro",
    abacate_subscription_id: OTHER_SUBS, current_period_end: new Date(Date.now() - 90 * DAY).toISOString(), membership_id: mid,
  });
  await admin.from("member_subscriptions").update({ created_at: new Date(Date.now() - 150 * DAY).toISOString() }).eq("id", fx.otherRowId);
  // C: viva, com 10 dias trazidos de outra assinatura.
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: new Date(Date.now() + 30 * DAY).toISOString(), carried_over_seconds: 10 * 86400 });
  await admin.from("member_subscriptions").update({ created_at: new Date().toISOString() }).eq("id", fx.rowId);
  const xPay = payment();
  await admin.from("membership_charges").insert({
    subscription_id: fx.otherRowId, membership_id: mid, area_id: fx.areaId, creator_id: fx.creatorId, user_id: fx.memberId,
    abacate_payment_id: xPay.id, payment_method: "card", amount_cents: 1990, gateway_fee_cents: 130, platform_fee_cents: 37, creator_net_cents: 1823,
    paid_at: new Date(Date.now() - 150 * DAY).toISOString(), funds_available_at: new Date(Date.now() - 120 * DAY).toISOString(),
  });
  const { processAbacatePayEvent } = await import("@/lib/payments/abacatepay-events");
  await processAbacatePayEvent({ id: `log_ev_xref_${fx.tag}`, event: "checkout.refunded", data: { checkout: { id: "bill_x", externalId: fx.otherRowId, frequency: "SUBSCRIPTION" }, payment: { id: xPay.id } } } as never);
  const { data: c } = await admin.from("member_subscriptions").select("carried_over_seconds").eq("id", fx.rowId).single();
  assert.equal(c!.carried_over_seconds, 10 * 86400, "dias de outra origem ficam");
  const m = await membership();
  assert.ok(new Date(m!.active_until).getTime() > Date.now() + 38 * DAY, "acesso com os dias trazidos");
});

test("cadeia A → B → C: reembolso de A tira os dias que seguiram até C", async () => {
  // Revisão: C criada depois do fim de A (estendido) mas dentro do de B
  // mantinha dias que vieram de A.
  await reset();
  const { data: product } = await admin.from("member_plan_products").select("id").eq("plan_id", fx.planId).eq("interval", "month").is("archived_at", null).single();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 60 * DAY).toISOString() });
  // A: criada há 20 dias, período até ontem.
  await setRow(fx.otherRowId, {
    status: "cancelada", canceled_at: new Date(Date.now() - 15 * DAY).toISOString(), canceled_by: "membro",
    abacate_subscription_id: OTHER_SUBS, current_period_end: new Date(Date.now() - DAY).toISOString(), membership_id: mid,
  });
  await admin.from("member_subscriptions").update({ created_at: new Date(Date.now() - 20 * DAY).toISOString() }).eq("id", fx.otherRowId);
  // B: criada há 10 dias (dentro de A), com dias de A, período até daqui a 20 dias.
  await setRow(fx.rowId, {
    status: "cancelada", canceled_at: new Date(Date.now() - 5 * DAY).toISOString(), canceled_by: "membro",
    abacate_subscription_id: SUBS, current_period_end: new Date(Date.now() + 20 * DAY).toISOString(), membership_id: mid, carried_over_seconds: 9 * 86400,
  });
  await admin.from("member_subscriptions").update({ created_at: new Date(Date.now() - 10 * DAY).toISOString() }).eq("id", fx.rowId);
  // C: criada agora (depois do fim de A, dentro de B), com dias que passaram por B.
  const { data: c } = await admin.from("member_subscriptions").insert({
    area_id: fx.areaId, plan_id: fx.planId, product_id: product!.id, user_id: fx.memberId, creator_id: fx.creatorId,
    interval: "month", amount_cents: 1990, status: "ativa", abacate_subscription_id: `subs_chainc_${fx.tag}`,
    current_period_end: new Date(Date.now() + 30 * DAY).toISOString(), membership_id: mid, carried_over_seconds: 29 * 86400,
  }).select("id").single();
  try {
    fake.subscription = provider(isoDay(-DAY), OTHER_SUBS, "cancelled");
    await handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" }, fx.otherRowId, OTHER_SUBS));
    const { data: after } = await admin.from("member_subscriptions").select("id, carried_over_seconds").in("id", [fx.rowId, c!.id]);
    for (const row of after!) assert.equal(row.carried_over_seconds, 0, `dias de A saem de ${row.id === fx.rowId ? "B" : "C"}`);
  } finally {
    await admin.from("member_subscriptions").delete().eq("id", c!.id);
  }
});

test("tirar do ar em segundo plano: se a área voltar ao ar, para e libera o repasse retido", async () => {
  const { cancelLiveSubscriptions } = await import("@/lib/member-subscriptions/cancel-server");
  await reset();
  const end = new Date(Date.now() + 20 * DAY).toISOString();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: end });
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: end });
  const pay = payment();
  await admin.from("membership_charges").insert({
    subscription_id: fx.rowId, membership_id: mid, area_id: fx.areaId, creator_id: fx.creatorId, user_id: fx.memberId,
    abacate_payment_id: pay.id, payment_method: "card", amount_cents: 1990, gateway_fee_cents: 130, platform_fee_cents: 37, creator_net_cents: 1823,
    paid_at: new Date().toISOString(), funds_available_at: new Date(Date.now() + 30 * DAY).toISOString(),
    period_start: new Date(Date.now() - DAY).toISOString(), period_end: end,
  });
  // A área está no ar (republicada antes de o lote rodar).
  fake.calls.length = 0;
  const canceled = await cancelLiveSubscriptions({ areaId: fx.areaId }, "area_unpublished", "criador", { stopIfRepublished: true });
  assert.equal(canceled, 0);
  assert.equal(fake.calls.filter((c: string) => c.startsWith("cancel:")).length, 0, "nenhuma assinatura cancelada");
  const { data: charge } = await admin.from("membership_charges").select("transfer_status, hold_reason").eq("abacate_payment_id", pay.id).single();
  assert.deepEqual(charge, { transfer_status: "pending", hold_reason: null }, "retenção desfeita");
});

test("contestação no cartão de quem já cancelou corta o acesso", async () => {
  // Revisão de segurança: só o reembolso recalculava; com a disputa o membro
  // tinha o dinheiro de volta e o acesso até o fim do período.
  await reset();
  const end = new Date(Date.now() + 300 * DAY).toISOString();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: end });
  await setRow(fx.rowId, {
    status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro",
    abacate_subscription_id: SUBS, current_period_end: end, membership_id: mid,
  });
  const pay = payment();
  await admin.from("membership_charges").insert({
    subscription_id: fx.rowId, membership_id: mid, area_id: fx.areaId, creator_id: fx.creatorId, user_id: fx.memberId,
    abacate_payment_id: pay.id, payment_method: "card", amount_cents: 1990, gateway_fee_cents: 130, platform_fee_cents: 37, creator_net_cents: 1823,
    paid_at: new Date().toISOString(), funds_available_at: new Date(Date.now() + 30 * DAY).toISOString(),
  });
  const { processAbacatePayEvent } = await import("@/lib/payments/abacatepay-events");
  await processAbacatePayEvent({ id: `log_ev_disp_${fx.tag}`, event: "checkout.disputed", data: { checkout: { id: "bill_d", externalId: fx.rowId, frequency: "SUBSCRIPTION" }, payment: { id: pay.id } } } as never);
  assert.equal((await membership())!.status, "cancelada", "acesso acaba com a contestação");
  // A disputa perdida depois não dá erro nem devolve o acesso.
  await processAbacatePayEvent({ id: `log_ev_lost_${fx.tag}`, event: "checkout.lost", data: { checkout: { id: "bill_d", externalId: fx.rowId, frequency: "SUBSCRIPTION" }, payment: { id: pay.id } } } as never);
  assert.equal((await membership())!.status, "cancelada");
});

test("reembolsado não recupera o prazo antigo assinando um mês", async () => {
  // Revisão de segurança: o fim na hora deixava o active_until antigo (um
  // ano), e a assinatura nova herdava esse prazo pelo "nunca encurta".
  await reset();
  const yearEnd = new Date(Date.now() + 360 * DAY).toISOString();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: yearEnd });
  await setRow(fx.otherRowId, { status: "ativa", abacate_subscription_id: OTHER_SUBS, membership_id: mid, current_period_end: yearEnd });
  fake.subscription = provider(isoDay(360 * DAY), OTHER_SUBS, "cancelled");
  await handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" }, fx.otherRowId, OTHER_SUBS));
  const ended = await membership();
  assert.equal(ended!.status, "cancelada");
  assert.ok(new Date(ended!.active_until).getTime() <= Date.now() + 60000, "o prazo vai junto com o fim");

  // Mesmo com um prazo antigo esquecido na membership encerrada, a nova não herda.
  await admin.from("memberships").update({ active_until: yearEnd }).eq("id", mid!);
  await setRow(fx.rowId, { status: "pendente" });
  fake.subscription = provider(isoDay(30 * DAY));
  await syncMemberSubscription(fx.rowId, event("completed", { payment: payment() }));
  const m = await membership();
  assert.equal(m!.status, "ativa");
  assert.ok(new Date(m!.active_until).getTime() < Date.now() + 40 * DAY, "só o mês pago");
});

test("aba antiga de outro plano paga com acesso pago correndo: não herda o período", async () => {
  // Revisão de segurança: checkout do plano caro aberto, assina anual
  // barato, cancela e paga a aba antiga: o plano caro ficava com o ano.
  await reset();
  const { data: premium } = await admin.from("member_plans").insert({ area_id: fx.areaId, name: "Plano Caro", price_cents: 9990 }).select("id").single();
  let originalProduct: { product_id: string; amount_cents: number } | null = null;
  try {
    const yearEnd = new Date(Date.now() + 360 * DAY).toISOString();
    const mid = await setMembership({ status: "ativa", source: "subscription", active_until: yearEnd });
    await setRow(fx.otherRowId, {
      status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro",
      abacate_subscription_id: OTHER_SUBS, current_period_end: yearEnd, membership_id: mid,
    });
    const { data: premiumProduct } = await admin.from("member_plan_products")
      .insert({ plan_id: premium!.id, interval: "month", price_cents: 9990, abacate_product_id: `prod_caro_${fx.tag}` })
      .select("id").single();
    const { data: original } = await admin.from("member_subscriptions").select("product_id, amount_cents").eq("id", fx.rowId).single();
    originalProduct = original!;
    const { error: moveError } = await admin.from("member_subscriptions")
      .update({ plan_id: premium!.id, product_id: premiumProduct!.id, amount_cents: 9990 }).eq("id", fx.rowId);
    assert.ifError(moveError);
    await setRow(fx.rowId, { status: "expirada" });
    fake.subscription = { ...provider(isoDay(30 * DAY)), amountCents: 9990 };
    const pay = { ...payment(), amountCents: 9990 };
    await syncMemberSubscription(fx.rowId, event("completed", { payment: pay }));
    const m = (await admin.from("memberships").select("plan_id, active_until").eq("id", mid!).single()).data!;
    assert.equal(m.plan_id, fx.planId, "o plano da membership não muda");
    assert.equal((await row()).status, "cancelada", "a assinatura paga é cancelada (reembolso manual)");
  } finally {
    if (originalProduct) {
      await admin.from("member_subscriptions").update({ plan_id: fx.planId, ...originalProduct }).eq("id", fx.rowId);
    }
    await admin.from("membership_charges").delete().eq("subscription_id", fx.rowId);
    await admin.from("member_plan_products").delete().eq("plan_id", premium!.id);
    await admin.from("member_plans").delete().eq("id", premium!.id);
  }
});

test("área tirada do ar e republicada: reembolso da assinatura nova mantém o período pago da anterior", async () => {
  // Revisão: o recálculo só aceitava canceladas pelo membro; a cancelada ao
  // tirar do ar (acesso pago até o fim) era ignorada.
  await reset();
  const end = new Date(Date.now() + 20 * DAY).toISOString();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: end });
  await setRow(fx.otherRowId, {
    status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "criador",
    abacate_subscription_id: OTHER_SUBS, current_period_end: end, membership_id: mid,
  });
  const pay = payment();
  await admin.from("membership_charges").insert({
    subscription_id: fx.otherRowId, membership_id: mid, area_id: fx.areaId, creator_id: fx.creatorId, user_id: fx.memberId,
    abacate_payment_id: pay.id, payment_method: "card", amount_cents: 1990, gateway_fee_cents: 130, platform_fee_cents: 37, creator_net_cents: 1823,
    paid_at: new Date().toISOString(), funds_available_at: new Date(Date.now() + 30 * DAY).toISOString(),
  });
  await orderCreation(fx.otherRowId, fx.rowId);
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: new Date(Date.now() + 30 * DAY).toISOString() });
  fake.subscription = provider(isoDay(30 * DAY), SUBS, "cancelled");
  await handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" }));
  const m = await membership();
  assert.equal(m!.status, "ativa");
  assert.ok(Math.abs(new Date(m!.active_until).getTime() - Date.parse(end)) < 60000, "até o fim do período pago da anterior");
});

async function captureAlerts(fn: () => Promise<unknown>): Promise<string[]> {
  const original = console.error;
  const alerts: string[] = [];
  console.error = (...args: unknown[]) => {
    alerts.push(args.map(String).join(" "));
  };
  try {
    await fn();
  } finally {
    console.error = original;
  }
  return alerts.filter((line) => line.includes("ALERTA"));
}

test("reembolso, contestação ou cancelamento em formato que não reconhecemos vira alerta", async () => {
  // Revisão de segurança: o formato do reembolso/disputa nunca foi visto na
  // sandbox; o que não casava passava em silêncio (dinheiro devolvido,
  // acesso mantido, repasse pago).
  const { processAbacatePayEvent } = await import("@/lib/payments/abacatepay-events");
  for (const name of ["checkout.refunded", "checkout.disputed", "checkout.lost"]) {
    const alerts = await captureAlerts(() =>
      processAbacatePayEvent({ id: `log_ev_odd_${name}_${fx.tag}`, event: name, data: { id: "bill_formato_novo" } } as never)
    );
    assert.equal(alerts.length, 1, `${name} sem dono gera alerta`);
  }
  const orphan = await captureAlerts(() =>
    processAbacatePayEvent({
      id: `log_ev_orphan_${fx.tag}`, event: "checkout.refunded",
      data: { checkout: { id: "bill_sem_dono", frequency: "SUBSCRIPTION" }, payment: { id: "pay_sem_dono" } },
    } as never)
  );
  assert.equal(orphan.length, 1, "reembolso de assinatura que não liga a nenhuma linha gera alerta");
  const odd = await captureAlerts(() =>
    processAbacatePayEvent({ id: `log_ev_oddsub_${fx.tag}`, event: "subscription.cancelled", data: {} } as never)
  );
  assert.equal(odd.length, 1, "subscription.* ilegível gera alerta");

  await reset();
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 20 * DAY).toISOString() });
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: new Date(Date.now() + 20 * DAY).toISOString() });
  fake.subscription = provider(isoDay(20 * DAY), SUBS, "cancelled");
  const unknown = await captureAlerts(() =>
    handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "Estorno solicitado pelo titular" }))
  );
  assert.ok(unknown.some((line) => line.includes("motivo não reconhecido")), "motivo desconhecido gera alerta");
  // Um cancelamento comum não alerta.
  await reset();
  const mid2 = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 20 * DAY).toISOString() });
  await setRow(fx.rowId, { status: "ativa", abacate_subscription_id: SUBS, membership_id: mid2, current_period_end: new Date(Date.now() + 20 * DAY).toISOString() });
  const normal = await captureAlerts(() =>
    handleSubscriptionEvent(event("cancelled", { subscriptionStatus: "cancelled", cancelledDueTo: "Cancelada pelo cliente no portal" }))
  );
  assert.equal(normal.filter((line) => line.includes("motivo não reconhecido")).length, 0);
});

test("tirar do ar: uma assinatura com erro não impede o cancelamento das outras", async () => {
  const { cancelLiveSubscriptions } = await import("@/lib/member-subscriptions/cancel-server");
  await reset();
  const { data: product } = await admin.from("member_plan_products").select("id").eq("plan_id", fx.planId).eq("interval", "month").is("archived_at", null).single();
  const extra: string[] = [];
  try {
    for (let i = 0; i < 6; i += 1) {
      const { data: user } = await admin.auth.admin.createUser({ email: `falha-${i}-${fx.tag}@teste.vippin`, email_confirm: true });
      extra.push(user.user!.id);
      await admin.from("profiles").upsert({ id: user.user!.id, email: `falha-${i}-${fx.tag}@teste.vippin`, role: "consumer", consumer_name: "Lote" }, { onConflict: "id" });
      await admin.from("member_subscriptions").insert({
        area_id: fx.areaId, plan_id: fx.planId, product_id: product!.id, user_id: user.user!.id, creator_id: fx.creatorId,
        interval: "month", amount_cents: 1990, status: "ativa", abacate_subscription_id: `subs_falha_${i}_${fx.tag}`,
        current_period_end: new Date(Date.now() + 20 * DAY).toISOString(),
      });
    }
    fake.calls.length = 0;
    fake.cancelFailIds.add(`subs_falha_0_${fx.tag}`);
    await assert.rejects(() => cancelLiveSubscriptions({ areaId: fx.areaId }, "area_unpublished"), /AbacatePay fora/);
    assert.equal(fake.calls.filter((c: string) => c.startsWith("cancel:subs_falha_")).length, 5, "as outras 5 foram canceladas");
    const { count } = await admin.from("member_subscriptions").select("id", { count: "exact", head: true }).in("user_id", extra).eq("status", "ativa");
    assert.equal(count, 1, "só a que falhou segue viva (o cron tenta de novo)");
  } finally {
    fake.cancelFailIds.clear();
    for (const id of extra) await admin.auth.admin.deleteUser(id);
  }
});

after(async () => {
  await fx.cleanup();
});
