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
  onGet: null as Hook,
  onCancel: null as Hook,
  onDelete: null as Hook,
};

async function once(key: "onGet" | "onCancel" | "onDelete") {
  const hook = fake[key];
  if (!hook) return;
  fake[key] = null;
  await hook();
}

export function getSubscriptionGateway() {
  return {
    async getSubscription() {
      await once("onGet");
      return fake.subscription;
    },
    async cancelSubscription(id: string) {
      if (fake.cancelFails) throw new Error("AbacatePay fora");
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
  fail: false,
  networkError: false,
  delayMs: 0,
  onSend: null as Hook,
  sent: [] as { amountCents: number; externalId: string }[],
};

export function getPaymentGateway() {
  return {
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
