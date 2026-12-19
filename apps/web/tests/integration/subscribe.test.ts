// Regressões do início da assinatura (07b): recusas, checkout reaproveitado,
// produto da AbacatePay por preço e corridas na criação do produto.
// Banco de teste + AbacatePay falsa. Rodar: ver apps/web/tests/README.md.
import "../harness/env.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createFixture } from "../harness/fixtures.ts";

const { fake } = (await import("@vippin/supabase/factories/payment-factory")) as never as {
  fake: Record<string, any>;
};
const { startSubscription } = await import("@/lib/member-subscriptions/subscribe-server");
const { createSupabaseAdminClient } = await import("@vippin/supabase/client/admin");
assert.ok(fake?.products, "rode com VIPPIN_FAKE_GATEWAY=1 (AbacatePay falsa)");

const fx = await createFixture();
const admin = createSupabaseAdminClient();
const buyer = {
  email: "buyer@example.test",
  billing: {
    name: "João Silva", document: "39053344705", phone: "11999999999",
    postalCode: "01310100", street: "Av. Paulista", number: "1000",
    district: "Bela Vista", city: "São Paulo", state: "SP",
  },
};
const ORIGIN = "https://vippin.test";
const start = (interval: "month" | "year" = "month", userId = fx.memberId) =>
  startSubscription({ ...buyer, userId, planId: fx.planId, interval, origin: ORIGIN });

async function expireLive() {
  await admin
    .from("member_subscriptions")
    .update({ status: "expirada" })
    .eq("area_id", fx.areaId)
    .eq("user_id", fx.memberId)
    .eq("status", "pendente");
}
async function products(interval: "month" | "year") {
  const { data } = await admin
    .from("member_plan_products")
    .select("id, price_cents, archived_at, abacate_product_id")
    .eq("plan_id", fx.planId)
    .eq("interval", interval)
    .order("created_at");
  return data ?? [];
}

test("criador não assina a própria área", async () => {
  await assert.rejects(() => start("month", fx.creatorId), /própria área/);
});

test("plano sem anual recusa o anual", async () => {
  await admin.from("member_plans").update({ annual_price_cents: null }).eq("id", fx.planId);
  try {
    await assert.rejects(() => start("year"), /não tem a opção anual/);
  } finally {
    await admin.from("member_plans").update({ annual_price_cents: 19900 }).eq("id", fx.planId);
  }
});

test("quem já é membro ativo não assina de novo", async () => {
  await admin.from("memberships").insert({
    area_id: fx.areaId,
    user_id: fx.memberId,
    plan_id: fx.planId,
    status: "ativa",
    source: "manual",
  });
  try {
    await assert.rejects(() => start(), /já é membro/);
  } finally {
    await admin.from("memberships").delete().eq("area_id", fx.areaId).eq("user_id", fx.memberId);
  }
});

test("assinante que cancelou pode assinar de novo; com assinatura viva, não", async () => {
  // Revisão: quem cancelava ficava preso até o acesso acabar (no anual, até um ano).
  await expireLive();
  const end = new Date(Date.now() + 20 * 86400000).toISOString();
  await admin.from("memberships").insert({
    area_id: fx.areaId, user_id: fx.memberId, plan_id: fx.planId,
    status: "ativa", source: "subscription", active_until: end,
  });
  try {
    await admin.from("member_subscriptions").update({
      status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro",
      abacate_subscription_id: `subs_resub_${fx.tag}`, current_period_end: end,
    }).eq("id", fx.otherRowId);
    const result = await start();
    assert.ok(result.checkoutUrl, "cancelada: pode assinar de novo");
    await expireLive();

    await admin.from("member_subscriptions").update({
      status: "ativa", canceled_at: null, canceled_by: null,
    }).eq("id", fx.otherRowId);
    await assert.rejects(() => start(), /já tem uma assinatura/, "viva: recusa");
  } finally {
    await admin.from("member_subscriptions").update({
      status: "expirada", canceled_at: null, canceled_by: null, abacate_subscription_id: null, current_period_end: null,
    }).eq("id", fx.otherRowId);
    await admin.from("memberships").delete().eq("area_id", fx.areaId).eq("user_id", fx.memberId);
  }
});

test("com acesso pago correndo, assinar de novo só no mesmo plano", async () => {
  // Revisão: anual barato cancelado + mensal caro levava os meses pagos
  // para o plano caro (canais restritos por plano).
  await expireLive();
  const { data: premium } = await admin
    .from("member_plans")
    .insert({ area_id: fx.areaId, name: "Plano Caro", price_cents: 9990 })
    .select("id")
    .single();
  const end = new Date(Date.now() + 300 * 86400000).toISOString();
  await admin.from("memberships").insert({
    area_id: fx.areaId, user_id: fx.memberId, plan_id: fx.planId,
    status: "ativa", source: "subscription", active_until: end,
  });
  try {
    await admin.from("member_subscriptions").update({
      status: "cancelada", canceled_at: new Date().toISOString(), canceled_by: "membro",
      abacate_subscription_id: `subs_plan_${fx.tag}`, current_period_end: end,
    }).eq("id", fx.otherRowId);
    await assert.rejects(
      () => startSubscription({ ...buyer, userId: fx.memberId, planId: premium!.id, interval: "month", origin: ORIGIN }),
      /espere esse acesso acabar/,
      "outro plano: recusa"
    );
    const same = await start("year");
    assert.ok(same.checkoutUrl, "mesmo plano (anual): pode");
    await expireLive();
  } finally {
    await admin.from("member_subscriptions").update({
      status: "expirada", canceled_at: null, canceled_by: null, abacate_subscription_id: null, current_period_end: null,
    }).eq("id", fx.otherRowId);
    await admin.from("memberships").delete().eq("area_id", fx.areaId).eq("user_id", fx.memberId);
    await admin.from("member_plan_products").delete().eq("plan_id", premium!.id);
    await admin.from("member_plans").delete().eq("id", premium!.id);
  }
});

test("checkout aberto é reaproveitado (duas abas não criam dois)", async () => {
  await expireLive();
  const first = await start();
  const second = await start();
  const { data } = await admin.from("member_subscriptions").select("abacate_customer_id")
    .eq("id", first.subscriptionId).single();
  assert.equal(data?.abacate_customer_id, "cust_fake");
  assert.equal(fake.checkouts.get(first.subscriptionId).customerId, "cust_fake");
  assert.equal(second.subscriptionId, first.subscriptionId);
  assert.equal(second.checkoutUrl, first.checkoutUrl);
  const { count } = await admin
    .from("member_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("area_id", fx.areaId)
    .eq("user_id", fx.memberId)
    .eq("status", "pendente");
  assert.equal(count, 1);
});

test("pendente recente ainda sem link: recusa em vez de duplicar", async () => {
  await expireLive();
  const { data: product } = await admin
    .from("member_plan_products")
    .select("id")
    .eq("plan_id", fx.planId)
    .eq("interval", "month")
    .is("archived_at", null)
    .single();
  await admin.from("member_subscriptions").insert({
    area_id: fx.areaId,
    plan_id: fx.planId,
    product_id: product!.id,
    user_id: fx.memberId,
    creator_id: fx.creatorId,
    interval: "month",
    amount_cents: 1990,
    status: "pendente",
  });
  await assert.rejects(() => start(), /sendo preparado/);
  await expireLive();
});

test("preço novo cria produto novo; preço antigo de volta reativa o mesmo (sem duplicar)", async () => {
  // Bug: voltar ao preço antigo tentava inserir o mesmo abacate_product_id (único).
  await expireLive();
  await admin.from("member_plans").update({ price_cents: 2490, annual_price_cents: 24900 }).eq("id", fx.planId);
  await start();
  await expireLive();
  let rows = await products("month");
  const at2490 = rows.filter((row) => row.price_cents === 2490 && !row.archived_at);
  assert.equal(at2490.length, 1, "produto de 24,90 vigente");

  await admin.from("member_plans").update({ price_cents: 1990, annual_price_cents: 19900 }).eq("id", fx.planId);
  // O produto de 19,90 do provedor "já existe" (criado numa tentativa anterior).
  const externalId1990 = `vippin-plan:${fx.planId}:month:1990`;
  const old = rows.find((row) => row.price_cents === 1990)!;
  fake.products.set(externalId1990, { id: old.abacate_product_id, externalId: externalId1990, priceCents: 1990, interval: "month" });
  await start();
  await expireLive();
  rows = await products("month");
  const live = rows.filter((row) => !row.archived_at);
  assert.equal(live.length, 1, "um produto vigente por plano e intervalo");
  assert.equal(live[0]!.id, old.id, "reativou a linha antiga");
  assert.equal(new Set(rows.map((row) => row.abacate_product_id)).size, rows.length, "sem produto duplicado");
});

test("produto criado ao mesmo tempo por outro checkout: usa o que existe", async () => {
  await expireLive();
  await admin.from("member_plans").update({ price_cents: 2990, annual_price_cents: 29900 }).eq("id", fx.planId);
  fake.createProductFails = true;
  try {
    const result = await start();
    assert.ok(result.checkoutUrl);
  } finally {
    fake.createProductFails = false;
    await expireLive();
    await admin.from("member_plans").update({ price_cents: 1990, annual_price_cents: 19900 }).eq("id", fx.planId);
  }
});

test("limite de tentativas: loop de assinar não gasta a AbacatePay (429)", async () => {
  // Revisão de segurança: alternar mensal/anual em loop criava checkouts sem fim.
  const { MAX_SUBSCRIBE_ATTEMPTS_PER_HOUR } = await import("@/lib/member-subscriptions/throttle-server");
  await expireLive();
  const { count } = await admin
    .from("member_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("area_id", fx.areaId)
    .eq("user_id", fx.memberId)
    .gt("created_at", new Date(Date.now() - 3600000).toISOString());
  const { data: product } = await admin.from("member_plan_products").select("id").eq("plan_id", fx.planId).eq("interval", "month").is("archived_at", null).single();
  const missing = Math.max(0, MAX_SUBSCRIBE_ATTEMPTS_PER_HOUR - (count ?? 0));
  if (missing > 0) {
    await admin.from("member_subscriptions").insert(
      Array.from({ length: missing }, () => ({
        area_id: fx.areaId, plan_id: fx.planId, product_id: product!.id, user_id: fx.memberId,
        creator_id: fx.creatorId, interval: "month", amount_cents: 1990, status: "expirada",
      }))
    );
  }
  const callsBefore = fake.calls.length;
  await assert.rejects(() => start("year"), /Muitas tentativas/);
  assert.equal(fake.calls.length, callsBefore, "nenhuma chamada à AbacatePay");
});

test("uma consulta/sessão na AbacatePay por vez por assinatura (status e portal)", async () => {
  const { claimProviderCall } = await import("@/lib/member-subscriptions/throttle-server");
  for (const column of ["last_reconciled_at", "portal_requested_at"] as const) {
    await admin.from("member_subscriptions").update({ [column]: null }).eq("id", fx.rowId);
    assert.equal(await claimProviderCall(fx.rowId, column), true, `${column}: primeira passa`);
    assert.equal(await claimProviderCall(fx.rowId, column), false, `${column}: repetida em seguida não passa`);
    assert.equal(await claimProviderCall(fx.rowId, column, 0), true, `${column}: depois do intervalo passa`);
  }
});

test("reserva da consulta nunca derruba a rota: erro do banco vira 'não consulta agora'", async () => {
  // Revisão: um erro aqui derrubava o polling da página de volta (500 sem JSON).
  const { claimProviderCall } = await import("@/lib/member-subscriptions/throttle-server");
  assert.equal(await claimProviderCall("nao-e-uuid", "last_reconciled_at"), false);
  assert.equal(await claimProviderCall("nao-e-uuid", "portal_requested_at"), false);
});

after(async () => {
  await fx.cleanup();
});
