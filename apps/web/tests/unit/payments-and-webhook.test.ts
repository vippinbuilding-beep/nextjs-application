// Regras puras de pagamento e do webhook da AbacatePay (sem banco).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { AbacatePayApiError } from "@vippin/supabase/infrastructure/abacatepay/abacatepay-client";
import {
  ABACATEPAY_WEBHOOK_PUBLIC_KEY,
  isSubscriptionCheckoutEvent,
  parseSubscriptionCheckoutChargeEvent,
  parseSubscriptionEvent,
  verifyAbacatePaySignature,
  verifyAbacatePayWebhookSecret,
} from "@vippin/supabase/infrastructure/abacatepay/abacatepay-webhook";
import { isClearPixRejection } from "@/lib/payments/payout-lock";
import { normalizeCard, splitSubscriptionCharge } from "@/lib/member-subscriptions/sync-server";

test("Pix: só recusa clara (4xx) pode virar 'falhou'; o resto é resultado desconhecido", () => {
  // Bug: um Pix que saiu, mas respondeu com erro de rede/5xx, era marcado
  // como falho e o cron mandava outro (pagamento em dobro).
  assert.ok(isClearPixRejection(new AbacatePayApiError("chave inválida", 400)));
  assert.ok(isClearPixRejection(new AbacatePayApiError("x", 422)));
  assert.ok(!isClearPixRejection(new AbacatePayApiError("timeout", 408)));
  assert.ok(!isClearPixRejection(new AbacatePayApiError("rate", 429)));
  assert.ok(!isClearPixRejection(new AbacatePayApiError("erro", 502)));
  assert.ok(!isClearPixRejection(new AbacatePayApiError("corpo ruim", 200)));
  assert.ok(!isClearPixRejection(new TypeError("fetch failed")));
});

test("taxas: a da AbacatePay sai antes da porcentagem da Vippin e a conta fecha", () => {
  const split = splitSubscriptionCharge(1990, 130);
  assert.equal(split.gatewayFeeCents, 130);
  assert.equal(split.gatewayFeeCents + split.platformFeeCents + split.creatorNetCents, 1990);
  assert.ok(split.creatorNetCents >= 0);
  // Taxa maior que o valor não deixa a parte do criador negativa.
  const extreme = splitSubscriptionCharge(100, 500);
  assert.equal(extreme.creatorNetCents, 0);
});

test("cartão: guarda só bandeira curta e os 4 últimos dígitos", () => {
  assert.deepEqual(normalizeCard({ lastFour: "4242", brand: "VISA" }), { card_brand: "VISA", card_last_four: "4242" });
  assert.deepEqual(normalizeCard({ lastFour: "4111111111114242", brand: "visa" }), { card_brand: "visa", card_last_four: "4242" });
  assert.equal(normalizeCard({ lastFour: "12", brand: "VISA" }), null);
  assert.equal(normalizeCard(undefined), null);
});

test("webhook: assinatura HMAC do corpo bruto e segredo em tempo constante", () => {
  const body = new TextEncoder().encode(JSON.stringify({ id: "log_1", event: "subscription.completed" }));
  const signature = createHmac("sha256", ABACATEPAY_WEBHOOK_PUBLIC_KEY).update(body).digest("base64");
  assert.ok(verifyAbacatePaySignature(body, signature));
  assert.ok(!verifyAbacatePaySignature(body, "outra"));
  assert.ok(!verifyAbacatePaySignature(body, null));
  assert.ok(verifyAbacatePayWebhookSecret({ header: "s3cr3t", query: null }, "s3cr3t"));
  assert.ok(verifyAbacatePayWebhookSecret({ header: null, query: "s3cr3t" }, "s3cr3t"));
  assert.ok(!verifyAbacatePayWebhookSecret({ header: "errado", query: null }, "s3cr3t"));
  // Sem segredo configurado, nada passa.
  assert.ok(!verifyAbacatePayWebhookSecret({ header: "x", query: null }, undefined));
});

test("webhook: checkout.completed de assinatura é ignorado; reembolso/disputa de assinatura viram evento de cobrança", () => {
  const completed = { id: "log_2", event: "checkout.completed", data: { checkout: { id: "bill_1", frequency: "SUBSCRIPTION" } } };
  assert.ok(isSubscriptionCheckoutEvent(completed));
  assert.equal(parseSubscriptionCheckoutChargeEvent(completed), null);

  const refunded = {
    id: "log_3",
    event: "checkout.refunded",
    data: { checkout: { id: "bill_1", externalId: "ext", frequency: "SUBSCRIPTION" }, payment: { id: "card_1" } },
  };
  assert.deepEqual(parseSubscriptionCheckoutChargeEvent(refunded), {
    eventId: "log_3",
    kind: "refunded",
    checkoutId: "bill_1",
    checkoutExternalId: "ext",
    metadata: {},
    paymentId: "card_1",
  });
  // Reembolso de compra avulsa (sem frequency SUBSCRIPTION) não é nosso.
  assert.equal(
    parseSubscriptionCheckoutChargeEvent({ ...refunded, data: { checkout: { id: "bill_2" } } }),
    null
  );
});

test("webhook: subscription.* normalizado, com motivo do cancelamento e cartão", () => {
  const event = parseSubscriptionEvent({
    id: "log_4",
    event: "subscription.cancelled",
    devMode: true,
    data: {
      subscription: { id: "subs_1", status: "CANCELLED", cancelledDueTo: "dispute_opened" },
      checkout: { id: "bill_1", externalId: "row-1", metadata: { memberSubscriptionId: "row-1" } },
      payment: { id: "card_9", amount: 1990, platformFee: 130, status: "APPROVED" },
      payerInformation: { method: "CARD", CARD: { number: "4242", brand: "VISA" } },
    },
  });
  assert.equal(event?.type, "cancelled");
  assert.equal(event?.subscriptionStatus, "cancelled");
  assert.equal(event?.cancelledDueTo, "dispute_opened");
  assert.equal(event?.payment?.feeCents, 130);
  assert.deepEqual(event?.card, { lastFour: "4242", brand: "VISA" });
  assert.equal(parseSubscriptionEvent({ id: "log_5", event: "subscription.completed", data: {} }), null);
});

test("falha de débito aceita rejectCode textual nas duas posições", () => {
  // A partial payment must not imply card when the method is missing.
  const parse = (data: object) => parseSubscriptionEvent({
    id: "log_6", event: "subscription.payment_failed", data: { subscription: { id: "subs_1" }, ...data },
  });
  const event = parse({ payment: { id: "pay_1", amount: 100, rejectCode: "AB01" }, rejectCode: "AB02" });
  assert.equal(event?.rejectCode, "AB01");
  assert.equal(event?.payment?.method, undefined);
  assert.equal(parse({ rejectCode: "AB02" })?.rejectCode, "AB02");
  assert.equal(parse({ payment: { rejectCode: 42 }, rejectCode: false })?.rejectCode, undefined);
});

test("webhook preserva o motivo de cancelamento do Pix", () => {
  // The sync uses the raw provider reason to decide access.
  const reason = "pix_automatic_authorization_refused";
  assert.equal(parseSubscriptionEvent({
    id: "log_7", event: "subscription.cancelled",
    data: { subscription: { id: "subs_1", cancelledDueTo: reason } },
  })?.cancelledDueTo, reason);
});

test("webhook: método de pagamento desconhecido conta como cartão (D+30)", () => {
  // Bug: um método com nome novo (ex.: CREDIT_CARD) ficava sem método e herdava
  // o Pix da assinatura, liberando em D+7 uma cobrança de cartão.
  const parse = (payment: object) =>
    parseSubscriptionEvent({
      id: "log_m",
      event: "subscription.renewed",
      data: { subscription: { id: "subs_1", status: "ACTIVE" }, payment: { id: "pay_m", amount: 100, ...payment } },
    });
  assert.equal(parse({ methods: ["CREDIT_CARD"] })?.payment?.method, "card");
  assert.equal(parse({ methods: ["PIX"] })?.payment?.method, "pix");
  assert.equal(parse({ methods: ["CARD"] })?.payment?.method, "card");
  // Sem o campo, a cobrança segue o método da assinatura.
  assert.equal(parse({})?.payment?.method, undefined);
});

test("sync uses a matching event customer when the provider omits it", async () => {
  const { subscriptionCustomerFields } = await import("@/lib/member-subscriptions/sync-server");
  const provider = { id: "subs_1", customerId: "" };
  const event = { subscriptionId: "subs_1", customerId: "cust_event" };
  assert.deepEqual(subscriptionCustomerFields(provider, event), { abacate_customer_id: "cust_event" });
  assert.deepEqual(subscriptionCustomerFields(provider, { ...event, subscriptionId: "subs_2" }), {});
  assert.deepEqual(subscriptionCustomerFields(provider), {});
});
