// Regressões do ciclo de vida da assinatura (sync, cancelamento, cron),
// contra o banco de teste e uma AbacatePay falsa. Cada cenário nasceu de um
// bug achado em revisão; o comentário de cada teste diz qual.
// Rodar: ver apps/web/tests/README.md.
import "../harness/env.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createFixture } from "../harness/fixtures.ts";

const { fake } = (await import("@vippin/supabase/factories/payment-factory")) as never as {
  fake: Record<string, any>;
};
const { syncMemberSubscription, handleSubscriptionEvent } = await import("@/lib/member-subscriptions/sync-server");
const { cancelLiveSubscriptions, cancelSubscriptionByMember } = await import("@/lib/member-subscriptions/cancel-server");
const { createSupabaseAdminClient } = await import("@vippin/supabase/client/admin");
assert.ok(fake, "rode com VIPPIN_FAKE_GATEWAY=1 (AbacatePay falsa)");

const fx = await createFixture();
const admin = createSupabaseAdminClient();
const AREA = fx.areaId;
const PLAN = fx.planId;
const CREATOR = fx.creatorId;
const U = fx.memberId;
const ROW = fx.rowId;
const OTHER_ROW = fx.otherRowId;
const SUBS = `subs_fake_${fx.tag}`;
const DAY = 86400000;
const provider = (end: string) => ({ id: SUBS, status: "active", method: "card", amountCents: 1990, currentPeriodEnd: end, customerId: "cust_fake" });
const sub = async () => (await admin.from("member_subscriptions").select("status, canceled_by, cancel_reason, membership_id").eq("id", ROW).single()).data!;
const mem = async () => (await admin.from("memberships").select("id, status, source").eq("area_id", AREA).eq("user_id", U).maybeSingle()).data;
const payment = (id: string) => ({ id, amountCents: 1990, feeCents: 130, method: "card", status: "APPROVED", createdAt: new Date() });

async function setRow(fields: Record<string, unknown>) {
  await admin.from("member_subscriptions").update({ canceled_at: null, canceled_by: null, cancel_reason: null, abacate_subscription_id: null, membership_id: null, ...fields }).eq("id", ROW);
}
async function setMembership(fields: Record<string, unknown> | null) {
  await admin.from("memberships").delete().eq("area_id", AREA).eq("user_id", U);
  if (!fields) return null;
  const { data } = await admin.from("memberships").insert({ area_id: AREA, user_id: U, plan_id: PLAN, ...fields }).select("id").single();
  return data!.id as string;
}

test("1. em atraso: período novo sem cobrança não devolve o acesso; com cobrança devolve", async () => {
  const known = new Date(Date.now() - 2 * DAY);
  const mid = await setMembership({ status: "inadimplente", source: "subscription", active_until: new Date(Date.now() + 5 * DAY).toISOString() });
  await setRow({ status: "inadimplente", abacate_subscription_id: SUBS, current_period_end: known.toISOString(), membership_id: mid });
  fake.subscription = provider(new Date(Date.now() + 28 * DAY).toISOString().slice(0, 10));
  assert.equal((await syncMemberSubscription(ROW)).status, "inadimplente");
  assert.equal((await mem())!.status, "inadimplente");
  // A renovação chegou (cobrança registrada), mas o evento não marcou o período.
  const pid = `card_fake_${Date.now()}`;
  await admin.from("membership_charges").insert({ subscription_id: ROW, membership_id: mid, area_id: AREA, creator_id: CREATOR, user_id: U,
    abacate_payment_id: pid, payment_method: "card", amount_cents: 1990, gateway_fee_cents: 130, platform_fee_cents: 37, creator_net_cents: 1823,
    paid_at: new Date().toISOString(), funds_available_at: new Date(Date.now() + 30 * DAY).toISOString() });
  assert.equal((await syncMemberSubscription(ROW)).status, "ativa");
  assert.equal((await mem())!.status, "ativa");
  await admin.from("membership_charges").delete().eq("abacate_payment_id", pid);
});

test("1b. ativa sem cobrança para o período novo: nada muda", async () => {
  const known = new Date(Date.now() - 2 * DAY);
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: known.toISOString() });
  await setRow({ status: "ativa", abacate_subscription_id: SUBS, current_period_end: known.toISOString(), membership_id: mid });
  fake.subscription = provider(new Date(Date.now() + 28 * DAY).toISOString().slice(0, 10));
  assert.equal((await syncMemberSubscription(ROW)).status, "ativa");
  const { data } = await admin.from("member_subscriptions").select("current_period_end").eq("id", ROW).single();
  assert.equal(new Date(data!.current_period_end).getTime(), known.getTime(), "período não avançou");
  const { data: m } = await admin.from("memberships").select("active_until").eq("id", mid).single();
  assert.equal(new Date(m!.active_until).getTime(), known.getTime(), "acesso não estendeu");
});

test("2c. reembolso da assinatura antiga com outra viva pagando: acesso fica", async () => {
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 20 * DAY).toISOString() });
  await setRow({ status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro", abacate_subscription_id: SUBS, membership_id: mid });
  const OTHER = OTHER_ROW;
  await admin.from("member_subscriptions").update({ status: "ativa", abacate_subscription_id: `subs_fake_new_${fx.tag}`, membership_id: mid, current_period_end: new Date(Date.now() + 20 * DAY).toISOString() }).eq("id", OTHER);
  try {
    fake.subscription = { ...provider("2027-01-30"), status: "cancelled" };
    await handleSubscriptionEvent({ eventId: "log_fake_refund3", type: "cancelled", devMode: true, subscriptionId: SUBS, subscriptionStatus: "cancelled",
      checkoutExternalId: ROW, metadata: {}, cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" } as any);
    assert.equal((await mem())!.status, "ativa");
  } finally {
    await admin.from("member_subscriptions").update({ status: "expirada", abacate_subscription_id: null, membership_id: null }).eq("id", OTHER);
  }
});

test("4. checkout confirmado durante a remoção: a assinatura é cancelada", async () => {
  await setMembership(null);
  await setRow({ status: "pendente", abacate_checkout_id: `bill_fake_${fx.tag}` });
  fake.calls.length = 0;
  fake.subscription = provider("2027-01-30");
  // Enquanto apaga o link, o pagamento ativa a linha (corrida).
  fake.onDelete = async () => {
    await admin.from("member_subscriptions").update({ status: "ativa", abacate_subscription_id: SUBS }).eq("id", ROW);
  };
  try {
    const n = await cancelLiveSubscriptions({ areaId: AREA, userId: U }, "member_removed");
    assert.equal(n, 1);
    assert.ok(fake.calls.includes(`cancel:${SUBS}`));
    assert.deepEqual([(await sub()).status, (await sub()).canceled_by], ["cancelada", "criador"]);
  } finally {
    fake.onDelete = null;
  }
});

test("2. cancelada pelo membro e depois reembolsada: acesso acaba", async () => {
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 20 * DAY).toISOString() });
  await setRow({ status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: new Date(Date.now() + 20 * DAY).toISOString() });
  fake.subscription = { ...provider("2027-01-30"), status: "cancelled" };
  await handleSubscriptionEvent({ eventId: "log_fake_refund", type: "cancelled", devMode: true, subscriptionId: SUBS, subscriptionStatus: "cancelled",
    checkoutExternalId: ROW, metadata: {}, cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" } as any);
  assert.equal((await mem())!.status, "cancelada");
});

test("2b. reembolso de uma duplicada (sem membership ligada) não corta o acesso", async () => {
  await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 20 * DAY).toISOString() });
  await setRow({ status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "sistema", abacate_subscription_id: SUBS });
  await handleSubscriptionEvent({ eventId: "log_fake_refund2", type: "cancelled", devMode: true, subscriptionId: SUBS, subscriptionStatus: "cancelled",
    checkoutExternalId: ROW, metadata: {}, cancelledDueTo: "Cancelada pelo reembolso pedido pelo cliente no portal" } as any);
  assert.equal((await mem())!.status, "ativa");
});

for (const [name, prep] of [
  ["checkout encerrado pelo criador", async () => {
    await setMembership(null);
    await setRow({ status: "pendente", abacate_checkout_id: `bill_fake_${fx.tag}` });
    await cancelLiveSubscriptions({ areaId: AREA, userId: U }, "member_removed");
    const s = await sub();
    assert.equal(s.status, "expirada");
    assert.match(s.cancel_reason!, /^Encerrado pelo criador:/);
  }],
  ["membro com acesso manual", async () => {
    await setMembership({ status: "ativa", source: "manual", active_until: null });
    await setRow({ status: "expirada" });
  }],
  ["área fora do ar", async () => {
    await setMembership(null);
    await setRow({ status: "expirada" });
    await admin.from("member_areas").update({ status: "draft" }).eq("id", AREA);
  }],
] as const) {
  test(`3. pago depois de encerrado (${name}): não ativa, cancela e registra a cobrança`, async () => {
    try {
      fake.calls.length = 0;
      await prep();
      const before = await mem();
      fake.subscription = provider("2027-01-30");
      assert.equal((await syncMemberSubscription(ROW)).status, "expirada", "polling espera o webhook");
      const pid = `card_fake3_${Date.now()}`;
      const r = await syncMemberSubscription(ROW, { eventId: "log_fake3", type: "completed", devMode: true, subscriptionId: SUBS, subscriptionStatus: "active",
        checkoutExternalId: ROW, metadata: {}, payment: payment(pid) } as any);
      assert.deepEqual(r, { status: "cancelada", activated: false, chargeRecorded: true });
      assert.ok(fake.calls.includes(`cancel:${SUBS}`));
      const s = await sub();
      assert.equal(s.canceled_by, "sistema");
      assert.deepEqual(await mem(), before, "membership intocada");
      // Revisão de segurança: a cobrança que não virou acesso não pode ir para o saque.
      const { data: held } = await admin.from("membership_charges").select("transfer_status, hold_reason").eq("abacate_payment_id", pid).single();
      assert.deepEqual(held, { transfer_status: "held", hold_reason: "not_activated" });
      await admin.from("membership_charges").delete().eq("abacate_payment_id", pid);
    } finally {
      await admin.from("member_areas").update({ status: "active" }).eq("id", AREA);
    }
  });
}

test("5. criador encerra no meio da sincronização: não reativa, cancela e registra", async () => {
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 9 * DAY).toISOString() });
  await setRow({ status: "pendente", abacate_checkout_id: `bill_fake_${fx.tag}` });
  fake.calls.length = 0;
  fake.subscription = provider("2027-01-30");
  fake.onGet = async () => {
    // O criador remove o membro depois de a sincronização ler a linha.
    await admin.from("member_subscriptions").update({ status: "expirada", cancel_reason: "Encerrado pelo criador: teste" }).eq("id", ROW);
    await admin.from("memberships").update({ status: "cancelada", canceled_at: new Date().toISOString() }).eq("id", mid);
  };
  const pid = `card_fake5_${Date.now()}`;
  const r = await syncMemberSubscription(ROW, { eventId: "log_fake5", type: "completed", devMode: true, subscriptionId: SUBS, subscriptionStatus: "active",
    checkoutExternalId: ROW, metadata: {}, payment: payment(pid) } as any);
  assert.equal(r.status, "cancelada");
  assert.equal(r.chargeRecorded, true);
  assert.ok(fake.calls.includes(`cancel:${SUBS}`));
  assert.equal((await mem())!.status, "cancelada", "membro removido continua sem acesso");
  await admin.from("membership_charges").delete().eq("abacate_payment_id", pid);
});

for (const actor of ["membro", "criador"] as const) {
  test(`6. renovação cobrada antes do cancelamento (${actor}) e processada depois`, async () => {
    const oldEnd = new Date(Date.now() + 2 * DAY);
    const mid = await setMembership({ status: "ativa", source: "subscription", active_until: oldEnd.toISOString() });
    await setRow({ status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: actor, abacate_subscription_id: SUBS, membership_id: mid, current_period_end: oldEnd.toISOString() });
    const newEnd = new Date(Date.now() + 32 * DAY).toISOString().slice(0, 10);
    fake.subscription = { ...provider(newEnd), status: "cancelled" };
    const pid = `card_fake6_${actor}_${Date.now()}`;
    const r = await syncMemberSubscription(ROW, { eventId: "log_fake6", type: "renewed", devMode: true, subscriptionId: SUBS, subscriptionStatus: "cancelled",
      checkoutExternalId: ROW, metadata: {}, payment: payment(pid) } as any);
    assert.equal(r.chargeRecorded, true);
    const { data: m } = await admin.from("memberships").select("active_until").eq("id", mid).single();
    if (actor === "membro") assert.ok(new Date(m!.active_until) > new Date(Date.now() + 30 * DAY), "acesso vai até o período pago");
    else assert.equal(new Date(m!.active_until).getTime(), oldEnd.getTime(), "acesso não volta");
    await admin.from("membership_charges").delete().eq("abacate_payment_id", pid);
  });
}

test("7. remoção depois da transição não é desfeita; remoção antiga é substituída", async () => {
  for (const [label, canceledAt, expected] of [
    ["no meio do caminho", new Date(Date.now() + 5000), "cancelada"],
    ["antiga (assinou de novo)", new Date(Date.now() - 30 * DAY), "ativa"],
  ] as const) {
    await setMembership({ status: "cancelada", source: "subscription", active_until: new Date(Date.now() - DAY).toISOString(), canceled_at: canceledAt.toISOString() });
    await setRow({ status: "pendente" });
    fake.subscription = provider("2027-01-30");
    const pid = `card_fake7_${Date.now()}`;
    await syncMemberSubscription(ROW, { eventId: "log_fake7", type: "completed", devMode: true, subscriptionId: SUBS, subscriptionStatus: "active",
      checkoutExternalId: ROW, metadata: {}, payment: payment(pid) } as any);
    assert.equal((await mem())!.status, expected, label);
    await admin.from("membership_charges").delete().eq("abacate_payment_id", pid);
  }
});

test("8. renovação entra durante o cancelamento do membro: acesso vai até o período novo", async () => {
  const oldEnd = new Date(Date.now() + 2 * DAY);
  const newEnd = new Date(Date.now() + 32 * DAY);
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: oldEnd.toISOString() });
  await setRow({ status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: oldEnd.toISOString() });
  fake.subscription = provider("2027-01-30");
  fake.onCancel = async () => {
    await admin.from("member_subscriptions").update({ current_period_end: newEnd.toISOString() }).eq("id", ROW);
    await admin.from("memberships").update({ active_until: newEnd.toISOString() }).eq("id", mid);
  };
  const r = await cancelSubscriptionByMember(ROW, U);
  assert.equal(r.activeUntil?.getTime(), newEnd.getTime());
  const { data: m } = await admin.from("memberships").select("active_until, status").eq("id", mid).single();
  assert.equal(new Date(m!.active_until).getTime(), newEnd.getTime());
  assert.equal(m!.status, "ativa");
});

test("9. criador não troca o plano de quem assina", async () => {
  const { changeAreaMemberPlan } = await import("@/lib/member-area/members-server");
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 9 * DAY).toISOString() });
  await assert.rejects(() => changeAreaMemberPlan({ id: AREA, creatorId: CREATOR }, mid!, PLAN), /segue a assinatura/);
  const manual = await setMembership({ status: "ativa", source: "manual", active_until: null });
  await changeAreaMemberPlan({ id: AREA, creatorId: CREATOR }, manual!, PLAN);
});

test("10. renovação com valor diferente do contratado: registra a cobrança, não estende, alerta", async () => {
  const known = new Date(Date.now() + 2 * DAY);
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: known.toISOString() });
  await setRow({ status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: known.toISOString() });
  const { data: r0 } = await admin.from("member_subscriptions").select("amount_cents").eq("id", ROW).single();
  fake.subscription = { ...provider(new Date(Date.now() + 32 * DAY).toISOString().slice(0, 10)), amountCents: 100 };
  const pid = `card_fake10_${Date.now()}`;
  const r = await syncMemberSubscription(ROW, { eventId: "log_fake10", type: "renewed", devMode: true, subscriptionId: SUBS, subscriptionStatus: "active",
    checkoutExternalId: ROW, metadata: {}, payment: { ...payment(pid), amountCents: 100 } } as any);
  assert.equal(r.chargeRecorded, true);
  const { data: m } = await admin.from("memberships").select("active_until").eq("id", mid).single();
  assert.equal(new Date(m!.active_until).getTime(), known.getTime(), "acesso não estendido");
  assert.ok(r0!.amount_cents !== 100);
  const { data: held } = await admin.from("membership_charges").select("transfer_status, hold_reason").eq("abacate_payment_id", pid).single();
  assert.deepEqual(held, { transfer_status: "held", hold_reason: "amount_mismatch" }, "repasse retido");
  await admin.from("membership_charges").delete().eq("abacate_payment_id", pid);
});

test("11. cancelar em atraso mantém a carência prometida", async () => {
  const { cancelSubscriptionByMember } = await import("@/lib/member-subscriptions/cancel-server");
  const periodEnd = new Date(Date.now() - 2 * DAY);
  const mid = await setMembership({ status: "inadimplente", source: "subscription", active_until: new Date(periodEnd.getTime() + 10 * DAY).toISOString() });
  await setRow({ status: "inadimplente", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: periodEnd.toISOString() });
  fake.subscription = provider("2027-01-30");
  const r = await cancelSubscriptionByMember(ROW, U);
  const { RENEWAL_GRACE_DAYS } = await import("@vippin/core/domain/member-subscription");
  assert.equal(RENEWAL_GRACE_DAYS, 10, "carência cobre as tentativas (4 × 2) + 2");
  assert.equal(r.activeUntil!.getTime(), periodEnd.getTime() + RENEWAL_GRACE_DAYS * DAY);
  const { data: m } = await admin.from("memberships").select("status, active_until").eq("id", mid).single();
  assert.equal(m!.status, "ativa", "acesso segue na carência");
  assert.equal(new Date(m!.active_until).getTime(), periodEnd.getTime() + RENEWAL_GRACE_DAYS * DAY);
});

test("12. cron não expira membership com assinatura ainda tentando cobrar", async () => {
  const { reconcileMemberSubscriptions } = await import("@/lib/member-subscriptions/reconcile-server");
  const mid = await setMembership({ status: "inadimplente", source: "subscription", active_until: new Date(Date.now() - 60000).toISOString() });
  await setRow({ status: "inadimplente", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: new Date(Date.now() - 11 * DAY).toISOString() });
  fake.subscription = provider(new Date(Date.now() - 11 * DAY).toISOString().slice(0, 10));
  await reconcileMemberSubscriptions({ areaId: AREA });
  assert.equal((await mem())!.status, "inadimplente", "segue inadimplente, não expirada");
  // Sem assinatura viva, expira.
  await setRow({ status: "expirada" });
  await reconcileMemberSubscriptions({ areaId: AREA });
  assert.equal((await mem())!.status, "expirada");
});

test("13. webhook de cancelamento chega durante o cancelamento do membro: autor, carência e aviso certos", async () => {
  const { cancelSubscriptionByMember } = await import("@/lib/member-subscriptions/cancel-server");
  const periodEnd = new Date(Date.now() - 2 * DAY);
  const mid = await setMembership({ status: "inadimplente", source: "subscription", active_until: new Date(periodEnd.getTime() + 10 * DAY).toISOString() });
  await setRow({ status: "inadimplente", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: periodEnd.toISOString() });
  fake.subscription = provider("2027-01-30");
  const { count: before } = await admin.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", CREATOR).eq("type", "creator_subscriber_canceled");
  fake.onCancel = async () => {
    // A AbacatePay manda o cancelled (motivo nulo = lojista) antes de voltarmos.
    await handleSubscriptionEvent({ eventId: "log_fake13", type: "cancelled", devMode: true, subscriptionId: SUBS, subscriptionStatus: "cancelled",
      checkoutExternalId: ROW, metadata: {}, cancelledDueTo: null } as any);
  };
  const r = await cancelSubscriptionByMember(ROW, U);
  const s1 = await sub();
  assert.equal(s1.canceled_by, "membro");
  const { data: m } = await admin.from("memberships").select("status, active_until").eq("id", mid).single();
  assert.equal(m!.status, "ativa", "carência mantida");
  assert.equal(r.activeUntil!.getTime(), periodEnd.getTime() + 10 * DAY);
  const { count: after } = await admin.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", CREATOR).eq("type", "creator_subscriber_canceled");
  assert.equal((after ?? 0) - (before ?? 0), 1, "criador avisado");
});

test("14. AbacatePay falha ao cancelar: a assinatura volta a ser viva e o erro sobe", async () => {
  const { cancelSubscriptionByMember } = await import("@/lib/member-subscriptions/cancel-server");
  const mid = await setMembership({ status: "ativa", source: "subscription", active_until: new Date(Date.now() + 9 * DAY).toISOString() });
  await setRow({ status: "ativa", abacate_subscription_id: SUBS, membership_id: mid, current_period_end: new Date(Date.now() + 9 * DAY).toISOString() });
  fake.cancelFails = true;
  try {
    await assert.rejects(() => cancelSubscriptionByMember(ROW, U), /AbacatePay fora/);
  } finally {
    fake.cancelFails = false;
  }
  const s1 = await sub();
  assert.deepEqual([s1.status, s1.canceled_by], ["ativa", null]);
});

test("controle: expirada comum (aba antiga) paga ainda ativa", async () => {
  await setMembership(null);
  await setRow({ status: "expirada" });
  fake.subscription = provider("2027-01-30");
  const pid = `card_fake4_${Date.now()}`;
  const r = await syncMemberSubscription(ROW, { eventId: "log_fake4", type: "completed", devMode: true, subscriptionId: SUBS, subscriptionStatus: "active",
    checkoutExternalId: ROW, metadata: {}, payment: payment(pid) } as any);
  assert.equal(r.activated, true);
  assert.equal((await mem())!.status, "ativa");
  await admin.from("membership_charges").delete().eq("abacate_payment_id", pid);
});


after(async () => {
  await fx.cleanup();
});
