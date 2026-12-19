import assert from "node:assert/strict";
import test from "node:test";
import { buildCheckoutOptions, parseCheckoutParam, formatCheckoutParam, resolveSubscribeMethod } from "@vippin/core/domain/member-checkout";

const buyer = {
  email: "buyer@example.test",
  billing: {
    name: "João Silva", document: "39053344705", phone: "11999999999",
    postalCode: "01310100", street: "Av. Paulista", number: "1000",
    district: "Bela Vista", city: "São Paulo", state: "SP",
  },
};
const id = "12345678-1234-4123-8123-123456789abc";
const plan = { id, name: "Basic", price_cents: 1000, annual_price_cents: 9000, benefits: "- A\n\n• B" };
const input = {
  plans: [plan, { ...plan, id: "other", annual_price_cents: null }],
  isOwner: false, isMember: false, isLoggedIn: false, isDraft: false, canResubscribe: false,
};

test("visitor starts monthly and sees only available intervals and positive savings", () => {
  const result = buildCheckoutOptions(input);
  assert.equal(result.mode, "buy");
  assert.equal(result.requiresLogin, true);
  assert.deepEqual(result.initial, { planId: id, interval: "month" });
  assert.deepEqual(result.plans[0].benefits, ["A", "B"]);
  assert.equal(result.plans[0].annualSavingsPercent, 25);
  assert.equal(result.plans[1].annualCents, null);
  assert.equal(buildCheckoutOptions({ ...input, plans: [{ ...plan, annual_price_cents: 12000 }] }).plans[0].annualSavingsPercent, 0);
  const param = formatCheckoutParam(result.initial!);
  assert.equal(param, id + ".month");
  assert.deepEqual(parseCheckoutParam(param, result.plans), result.initial);
  for (const invalid of ["missing.month", id + ".week", "other.year", "junk", id + ".month.x"]) {
    assert.equal(parseCheckoutParam(invalid, result.plans), null);
  }
});

test("only the current plan can be renewed while access lasts", () => {
  const renewal = { ...input, isMember: true, isLoggedIn: true, canResubscribe: true };
  const result = buildCheckoutOptions({ ...renewal, currentPlanId: "other" });
  assert.equal(result.mode, "resubscribe");
  assert.equal(result.initial?.planId, "other");
  assert.ok(result.plans[0].disabledReason);
  assert.equal(parseCheckoutParam(id + ".month", result.plans), null);
  const retired = buildCheckoutOptions({ ...renewal, currentPlanId: "retired" });
  assert.equal(retired.initial, null);
  assert.ok(retired.plans.every(p => p.disabledReason));
});

test("no options outside checkout", () => {
  for (const [mode, patch] of Object.entries({ member: { isMember: true }, owner: { isOwner: true }, draft: { isDraft: true }, unavailable: { plans: [] } })) {
    const result = buildCheckoutOptions({ ...input, ...patch });
    assert.equal(result.mode, mode);
    assert.deepEqual(result.plans, []);
    assert.equal(result.initial, null);
  }
});

test("payment defaults to card and Pix requires opt-in", () => {
  assert.equal(resolveSubscribeMethod(undefined, false), "card");
  assert.equal(resolveSubscribeMethod("pix", true), "pix");
  assert.throws(() => resolveSubscribeMethod("pix", false), /Pix Automático ainda não está disponível\./);
  assert.throws(() => resolveSubscribeMethod("cash", true));
});

test("the server rejects disabled Pix before contacting the database or gateway", async () => {
  const { startSubscription } = await import("@/lib/member-subscriptions/subscribe-server");
  const previous = process.env.PIX_AUTOMATIC_ENABLED;
  try {
    process.env.PIX_AUTOMATIC_ENABLED = "false";
    await assert.rejects(startSubscription({
      ...buyer, planId: id, userId: "user", origin: "http://localhost", interval: "month", method: "pix",
    }), { status: 400, message: "Pix Automático ainda não está disponível." });
  } finally {
    if (previous === undefined) delete process.env.PIX_AUTOMATIC_ENABLED;
    else process.env.PIX_AUTOMATIC_ENABLED = previous;
  }
});

test("a pending checkout can only be reused with its original payment method", async () => {
  // Bug: matching plan, interval and amount could reuse a card link for Pix.
  const { canReuseCheckout } = await import("@vippin/core/domain/member-checkout");
  const pending = {
    abacate_customer_id: "cust_1", plan_id: id, interval: "month", amount_cents: 1000, checkout_method: "card",
    checkout_url: "https://example.test/pay", checkout_expires_at: "2030-01-01T00:00:00Z",
  };
  const request = { customerId: "cust_1", planId: id, interval: "month", priceCents: 1000, method: "card" } as const;
  const now = Date.UTC(2026, 11, 18);
  assert.equal(canReuseCheckout(pending, request, now), true);
  assert.equal(canReuseCheckout(pending, { ...request, customerId: "cust_2" }, now), false);
  assert.equal(canReuseCheckout({ ...pending, abacate_customer_id: null }, request, now), false);
  assert.equal(canReuseCheckout(pending, { ...request, method: "pix" }, now), false);
  assert.equal(canReuseCheckout(pending, request, Date.UTC(2030, 0, 1)), false);
});

test("billing validates each field and returns only normalized customer data", async () => {
  const { parseSubscriptionBilling } = await import("@vippin/core/domain/member-checkout");
  const parse = (input: unknown) => parseSubscriptionBilling(input, "pix");
  const { billing } = buyer;
  assert.deepEqual(parse({ ...billing, email: "ignored", name: " João Silva ", state: " sp ", complement: "  " }), billing);
  assert.equal(parse({ ...billing, document: "11222333000181", complement: "  A  " }).complement, "A");
  assert.throws(() => parse(null), /Informe o nome completo/);
  for (const [field, message] of Object.entries({
    name: "Informe o nome completo.", document: "CPF ou CNPJ inválido.",
    phone: "Telefone inválido (DDD + número).", postalCode: "CEP inválido.",
    street: "Informe a rua.", number: "Informe o número (ou S/N).",
    district: "Informe o bairro.", city: "Informe a cidade.", state: "Informe a UF.",
  })) {
    assert.throws(() => parse({ ...billing, [field]: " " }), { message });
  }
  for (const field of ["name", "street", "number", "district", "city", "complement"]) {
    assert.throws(() => parse({ ...billing, [field]: "x".repeat(field === "number" ? 21 : 121) }));
  }
});

test("cartão: só nome, CPF e telefone; o endereço fica com a página da AbacatePay", async () => {
  // Bug: no cartão a AbacatePay pede o endereço de novo (não aceita o do
  // cliente), então o comprador digitava o endereço duas vezes.
  const { parseSubscriptionBilling } = await import("@vippin/core/domain/member-checkout");
  const { name, document, phone } = buyer.billing;
  assert.deepEqual(parseSubscriptionBilling({ name, document, phone, postalCode: "x", street: "" }, "card"), { name, document, phone });
  assert.throws(() => parseSubscriptionBilling({ name, document, phone: "1" }, "card"), /Telefone inválido/);
  // No Pix o endereço continua obrigatório (é ele que pula a etapa de endereço).
  assert.throws(() => parseSubscriptionBilling({ name, document, phone }, "pix"), /CEP inválido/);
});
