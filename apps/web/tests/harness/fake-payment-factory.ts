// AbacatePay falsa para os testes de integração. O estado é controlado pelo
// teste (assinatura devolvida, falhas, ganchos que simulam corridas) e as
// chamadas ficam registradas. Os repositórios continuam os reais.
import { AbacatePayApiError } from "../../../../packages/supabase/src/infrastructure/abacatepay/abacatepay-client.ts";

export { getOrderRepository } from "../../../../packages/supabase/src/factories/payment-factory.ts";

type Hook = null | (() => Promise<void>);

export const fake = {
  subscription: null as Record<string, unknown> | null,
  calls: [] as string[],
  cancelFails: false,
  /** Assinaturas cujo cancelamento falha (as outras seguem normais). */
  cancelFailIds: new Set<string>(),
  onGet: null as Hook,
  onCancel: null as Hook,
  onDelete: null as Hook,
  /** Produtos com ciclo "criados" na AbacatePay, por externalId. */
  products: new Map<string, { id: string; externalId: string; priceCents: number; interval: string }>(),
  /** Próximo create de produto falha (ex.: outro checkout criou ao mesmo tempo). */
  createProductFails: false,
  /** Checkouts por externalId (repetir o externalId devolve o mesmo, como lá). */
  checkouts: new Map<string, { id: string; url: string; externalId: string }>(),
};

async function once(key: "onGet" | "onCancel" | "onDelete") {
  const hook = fake[key];
  if (!hook) return;
  fake[key] = null;
  await hook();
}

export function getSubscriptionGateway() {
  return {
    async createCustomer() {
      return { id: "cust_fake" };
    },
    async findRecurringProduct(externalId: string) {
      return fake.products.get(externalId) ?? null;
    },
    async createRecurringProduct(input: { externalId: string; priceCents: number; interval: string }) {
      const product = {
        id: `prod_fake_${fake.products.size + 1}_${Date.now()}`,
        externalId: input.externalId,
        priceCents: input.priceCents,
        interval: input.interval,
      };
      fake.calls.push(`createProduct:${input.externalId}`);
      if (fake.createProductFails) {
        fake.createProductFails = false;
        // O produto foi criado por "outra" chamada; esta recebe o erro de repetido.
        fake.products.set(input.externalId, product);
        throw new Error("Product with externalId already exists");
      }
      fake.products.set(input.externalId, product);
      return product;
    },
    async createSubscriptionCheckout(input: { externalId: string; customerId?: string }) {
      const existing = fake.checkouts.get(input.externalId);
      if (existing) return { ...existing, status: "pending", amountCents: 0 };
      const checkout = {
        id: `bill_fake_${fake.checkouts.size + 1}_${Date.now()}`,
        customerId: input.customerId,
        url: `https://pay.example.test/${input.externalId}`,
        externalId: input.externalId,
      };
      fake.calls.push(`createCheckout:${input.externalId}`);
      fake.checkouts.set(input.externalId, checkout);
      return { ...checkout, status: "pending", amountCents: 0 };
    },
    async getSubscription() {
      await once("onGet");
      return fake.subscription;
    },
    async cancelSubscription(id: string) {
      if (fake.cancelFails || fake.cancelFailIds.has(id)) throw new Error("AbacatePay fora");
      fake.calls.push(`cancel:${id}`);
      await once("onCancel");
      if (fake.subscription) fake.subscription.status = "cancelled";
      return { alreadyInactive: false };
    },
    async deleteSubscriptionCheckout(id: string) {
      fake.calls.push(`delete:${id}`);
      await once("onDelete");
    },
  } as never;
}

export const pix = {
  chargeStatus: "pending" as "pending" | "paid" | "expired",
  charges: [] as { amountCents: number; description?: string; metadata: { recordingPurchaseId: string } }[],
  fail: false,
  networkError: false,
  delayMs: 0,
  onSend: null as Hook,
  sent: [] as { amountCents: number; externalId: string }[],
};

export function getPaymentGateway() {
  return {
    async getPixChargeStatus() { return pix.chargeStatus; },
    async createPixCharge(input: typeof pix.charges[number]) {
      pix.charges.push(input);
      return { id: crypto.randomUUID(), brCode: "code", brCodeBase64: "image", expiresAt: new Date(Date.now() + 3600000) };
    },
    async sendPix(input: { amountCents: number; externalId: string }) {
      if (pix.fail) throw new AbacatePayApiError("Pix falso recusado", 400);
      if (pix.networkError) throw new TypeError("fetch failed");
      if (pix.onSend) {
        const hook = pix.onSend;
        pix.onSend = null;
        await hook();
      }
      if (pix.delayMs) await new Promise((resolve) => setTimeout(resolve, pix.delayMs));
      pix.sent.push(input);
      return { id: `tran_fake_${pix.sent.length}_${Date.now()}` };
    },
  } as never;
}
