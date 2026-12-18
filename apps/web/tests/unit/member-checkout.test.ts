import assert from "node:assert/strict";
import test from "node:test";
import { buildCheckoutOptions, parseCheckoutParam, formatCheckoutParam, resolveSubscribeMethod } from "@vippin/core/domain/member-checkout";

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
      planId: id, userId: "user", origin: "http://localhost", interval: "month", method: "pix",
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
    plan_id: id, interval: "month", amount_cents: 1000, checkout_method: "card",
    checkout_url: "https://example.test/pay", checkout_expires_at: "2030-01-01T00:00:00Z",
  };
  const request = { planId: id, interval: "month", priceCents: 1000, method: "card" } as const;
  const now = Date.UTC(2026, 11, 18);
  assert.equal(canReuseCheckout(pending, request, now), true);
  assert.equal(canReuseCheckout(pending, { ...request, method: "pix" }, now), false);
  assert.equal(canReuseCheckout(pending, request, Date.UTC(2030, 0, 1)), false);
});
