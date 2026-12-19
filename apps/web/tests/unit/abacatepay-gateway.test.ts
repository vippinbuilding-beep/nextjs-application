// Regressões do cliente/gateway de assinaturas da AbacatePay (07a), com o
// `fetch` substituído: confere a requisição que sai e o tratamento das
// respostas que a sandbox mostrou. Sem rede.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";

process.env.ABACATEPAY_API_KEY = "abc_dev_teste";
process.env.ABACATEPAY_BASE_URL = "https://api.abacate.test/v2";

const { AbacatePaySubscriptionGateway } = await import(
  "@vippin/supabase/infrastructure/abacatepay/abacatepay-subscription-gateway"
);

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: { data: {} } };
const realFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
});

test("apagar checkout manda o id na query (no corpo a API responde 422)", async () => {
  reply = { status: 200, body: { data: { ok: true } } };
  await new AbacatePaySubscriptionGateway().deleteSubscriptionCheckout("bill_123");
  const call = calls[0]!;
  assert.equal(call.init.method, "POST");
  assert.match(call.url, /\/subscriptions\/checkouts\/delete\?id=bill_123$/);
  assert.equal(call.init.body, undefined);
});

test("cancelar de novo ('não existe ou não ativa') não é erro", async () => {
  reply = { status: 400, body: { data: null, error: "Subscription doesn't exists or not active." } };
  const result = await new AbacatePaySubscriptionGateway().cancelSubscription("subs_1");
  assert.deepEqual(result, { alreadyInactive: true });
  assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), { id: "subs_1" });
});

test("assinatura não encontrada vem como 400 e vira null", async () => {
  reply = { status: 400, body: { data: null, error: "Subscription not found" } };
  assert.equal(await new AbacatePaySubscriptionGateway().getSubscription({ id: "subs_x" }), null);
});

test("outros erros sobem com o status (para decidir se é recusa clara)", async () => {
  reply = { status: 503, body: { data: null, error: "indisponível" } };
  await assert.rejects(
    () => new AbacatePaySubscriptionGateway().getSubscription({ id: "subs_x" }),
    (error: { status?: number }) => error.status === 503
  );
});

test("timeout só em leitura: POST (não idempotente) sem AbortSignal", async () => {
  reply = { status: 200, body: { data: { id: "subs_1", status: "ACTIVE", amount: 1990, method: "CARD" } } };
  const gateway = new AbacatePaySubscriptionGateway();
  await gateway.getSubscription({ checkoutExternalId: "row-1" });
  assert.ok(calls[0]!.init.signal, "GET tem timeout");
  assert.match(calls[0]!.url, /externalId=row-1/);
  reply = { status: 200, body: { data: { id: "subs_1" } } };
  await gateway.cancelSubscription("subs_1");
  assert.equal(calls[1]!.init.signal, undefined, "POST não aborta no meio (poderia duplicar)");
});

test("checkout de assinatura: só cartão, sem parcelas, com retryPolicy e externalId", async () => {
  reply = { status: 200, body: { data: { id: "bill_1", externalId: "row-1", url: "https://pay", amount: 1990, status: "PENDING" } } };
  const checkout = await new AbacatePaySubscriptionGateway().createSubscriptionCheckout({
    externalId: "row-1",
    customerId: "cust_1",
    productId: "prod_1",
    methods: ["card"],
    maxInstallments: 1,
    retryPolicy: { maxRetry: 4, retryEvery: 2 },
    completionUrl: "https://vippin.test/volta",
  });
  assert.equal(checkout.status, "pending");
  const body = JSON.parse(String(calls[0]!.init.body));
  assert.equal(body.customerId, "cust_1");
  assert.deepEqual(body.methods, ["CARD"]);
  assert.deepEqual(body.card, { maxInstallments: 1 });
  assert.deepEqual(body.retryPolicy, { maxRetry: 4, retryEvery: 2 });
  assert.equal(body.externalId, "row-1");
});

test("customer creation sends both zip codes and returns only the provider id", async () => {
  const input = {
    email: "buyer@example.test", name: "João Silva", taxId: "39053344705", cellphone: "11999999999",
    address: { zipCode: "01310100", street: "Av. Paulista", number: "1000", complement: "Apto 1",
      neighborhood: "Bela Vista", city: "São Paulo", state: "SP" },
  };
  reply = { status: 200, body: { data: { id: "cust_1", ...input } } };
  assert.deepEqual(await new AbacatePaySubscriptionGateway().createCustomer(input), { id: "cust_1" });
  const { url, init } = calls[0]!;
  assert.match(url, /\/v2\/customers\/create$/);
  assert.equal(init.method, "POST");
  assert.deepEqual(JSON.parse(String(init.body)), { ...input, zipCode: input.address.zipCode });
});
