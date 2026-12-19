import "server-only";

import type { BillingInterval } from "@vippin/core/models/member-subscription";
import type {
  CancelSubscriptionResult,
  CreateRecurringProductInput,
  CreateSubscriptionCheckoutInput,
  CreateSubscriptionCustomerInput,
  ProviderSubscription,
  RecurringProduct,
  SubscriptionCheckout,
  SubscriptionCheckoutStatus,
  SubscriptionGateway,
  SubscriptionPaymentMethod,
} from "@vippin/core/payments/subscription-gateway";
import { AbacatePayApiError, AbacatePayClient } from "./abacatepay-client";

type AbacateCycle = "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY" | "SEMIANNUALLY" | "ANNUALLY";
type AbacateMethod = "CARD" | "PIX";

interface AbacateProduct {
  id: string;
  externalId: string;
  price: number;
  cycle: AbacateCycle | null;
}

interface AbacateSubscriptionCheckout {
  id: string;
  externalId: string | null;
  url: string;
  amount: number;
  status: string;
}

interface AbacateSubscription {
  id: string;
  checkoutId: string | null;
  customerId: string | null;
  amount: number;
  status: "ACTIVE" | "CANCELLED" | string;
  method: AbacateMethod;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  nextChargeAt?: string | null;
}

const NOT_FOUND_MESSAGES = new Set([
  "Subscription not found",
  "Product not found",
  "Checkout not found",
]);

const ALREADY_INACTIVE_MESSAGE = "Subscription doesn't exists or not active.";

function isNotFound(error: unknown): boolean {
  return error instanceof AbacatePayApiError && NOT_FOUND_MESSAGES.has(error.message);
}

function toCycle(interval: BillingInterval): AbacateCycle {
  return interval === "year" ? "ANNUALLY" : "MONTHLY";
}

function fromCycle(cycle: AbacateCycle | null): BillingInterval | null {
  if (cycle === "MONTHLY") return "month";
  if (cycle === "ANNUALLY") return "year";
  return null;
}

function toMethod(method: SubscriptionPaymentMethod): AbacateMethod {
  return method === "pix" ? "PIX" : "CARD";
}

function fromMethod(method: AbacateMethod | string): SubscriptionPaymentMethod {
  return method === "PIX" ? "pix" : "card";
}

function mapCheckoutStatus(status: string): SubscriptionCheckoutStatus {
  switch (status) {
    case "PAID":
    case "ACTIVE":
    case "REDEEMED":
      return "paid";
    case "EXPIRED":
      return "expired";
    case "CANCELLED":
      return "cancelled";
    case "REFUNDED":
      return "refunded";
    case "UNDER_DISPUTE":
      return "disputed";
    default:
      return "pending";
  }
}

function toProduct(data: AbacateProduct): RecurringProduct {
  return {
    id: data.id,
    externalId: data.externalId,
    priceCents: data.price,
    interval: fromCycle(data.cycle),
  };
}

function toCheckout(data: AbacateSubscriptionCheckout): SubscriptionCheckout {
  return {
    id: data.id,
    externalId: data.externalId ?? undefined,
    url: data.url,
    status: mapCheckoutStatus(data.status),
    amountCents: data.amount,
  };
}

function mapSubscriptionStatus(status: string): ProviderSubscription["status"] {
  if (status === "ACTIVE") return "active";
  if (status === "CANCELLED") return "cancelled";
  return "unknown";
}

function toSubscription(data: AbacateSubscription): ProviderSubscription {
  return {
    id: data.id,
    checkoutId: data.checkoutId ?? undefined,
    customerId: data.customerId ?? undefined,
    amountCents: data.amount,
    status: mapSubscriptionStatus(data.status),
    method: fromMethod(data.method),
    currentPeriodStart: data.currentPeriodStart ?? undefined,
    currentPeriodEnd: data.currentPeriodEnd ?? undefined,
    nextChargeAt: data.nextChargeAt ?? undefined,
  };
}

/**
 * Assinaturas nativas da AbacatePay (REST v2), testadas na sandbox em
 * 12/12/2026 (ver `docs/issue-25-area-de-membros/07-assinatura-cartao.md`).
 * O SDK instalado tem um modelo antigo de assinatura, então usamos `fetch`.
 */
export class AbacatePaySubscriptionGateway implements SubscriptionGateway {
  private readonly client = new AbacatePayClient();

  async findRecurringProduct(externalId: string): Promise<RecurringProduct | null> {
    try {
      const data = await this.client.request<AbacateProduct>("GET", "/products/get", {
        query: { externalId },
      });
      return toProduct(data);
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async createRecurringProduct(input: CreateRecurringProductInput): Promise<RecurringProduct> {
    const data = await this.client.request<AbacateProduct>("POST", "/products/create", {
      body: {
        externalId: input.externalId,
        name: input.name,
        ...(input.description ? { description: input.description } : {}),
        price: input.priceCents,
        currency: "BRL",
        cycle: toCycle(input.interval),
      },
    });
    return toProduct(data);
  }

  async createCustomer(input: CreateSubscriptionCustomerInput): Promise<{ id: string }> {
    const data = await this.client.request<{ id: string }>("POST", "/customers/create", {
      body: input.address ? { ...input, zipCode: input.address.zipCode } : input,
    });
    if (typeof data?.id !== "string" || !data.id.trim()) throw new Error("Missing customer ID");
    return { id: data.id };
  }

  async createSubscriptionCheckout(
    input: CreateSubscriptionCheckoutInput
  ): Promise<SubscriptionCheckout> {
    const data = await this.client.request<AbacateSubscriptionCheckout>(
      "POST",
      "/subscriptions/create",
      {
        body: {
          customerId: input.customerId,
          items: [{ id: input.productId, quantity: 1 }],
          methods: input.methods.map(toMethod),
          externalId: input.externalId,
          completionUrl: input.completionUrl,
          ...(input.returnUrl ? { returnUrl: input.returnUrl } : {}),
          ...(input.metadata ? { metadata: input.metadata } : {}),
          ...(input.retryPolicy ? { retryPolicy: input.retryPolicy } : {}),
          ...(input.maxInstallments
            ? { card: { maxInstallments: input.maxInstallments } }
            : {}),
        },
      }
    );
    return toCheckout(data);
  }

  async getSubscriptionCheckout(checkoutId: string): Promise<SubscriptionCheckout | null> {
    try {
      const data = await this.client.request<AbacateSubscriptionCheckout>(
        "GET",
        "/subscriptions/checkouts/get",
        { query: { id: checkoutId } }
      );
      return toCheckout(data);
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async deleteSubscriptionCheckout(checkoutId: string): Promise<void> {
    // O id vai na query: no corpo a API responde 422 "Property 'id' is missing".
    await this.client.request<unknown>("POST", "/subscriptions/checkouts/delete", {
      query: { id: checkoutId },
    });
  }

  async getSubscription(
    query: { id: string } | { checkoutExternalId: string }
  ): Promise<ProviderSubscription | null> {
    try {
      const data = await this.client.request<AbacateSubscription>("GET", "/subscriptions/get", {
        query: "id" in query ? { id: query.id } : { externalId: query.checkoutExternalId },
      });
      return toSubscription(data);
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async cancelSubscription(subscriptionId: string): Promise<CancelSubscriptionResult> {
    try {
      await this.client.request<AbacateSubscription>("POST", "/subscriptions/cancel", {
        body: { id: subscriptionId },
      });
      return { alreadyInactive: false };
    } catch (error) {
      if (error instanceof AbacatePayApiError && error.message === ALREADY_INACTIVE_MESSAGE) {
        return { alreadyInactive: true };
      }
      throw error;
    }
  }

  async createCustomerPortalUrl(input: {
    customerId: string;
    checkoutId: string;
  }): Promise<string> {
    const data = await this.client.request<{ url: string }>("POST", "/customer-portal/create", {
      body: { customerId: input.customerId, checkoutId: input.checkoutId },
    });
    return data.url;
  }
}
