import type { BillingInterval } from "../models/member-subscription";

/**
 * Assinaturas recorrentes no provedor de pagamento (hoje, as assinaturas
 * nativas da AbacatePay). O provedor guarda o cartão, cobra cada ciclo e
 * tenta de novo quando falha; a Vippin só cria o checkout, lê o estado e
 * cancela. Valores em centavos; datas sem hora ficam como string
 * (`"2027-01-12"`) e são convertidas em `@vippin/core/domain/member-subscription`.
 */

export type SubscriptionPaymentMethod = "card" | "pix";

export interface CreateRecurringProductInput {
  /** Único por loja: o provedor recusa repetido. Inclui o preço. */
  externalId: string;
  name: string;
  description?: string;
  priceCents: number;
  interval: BillingInterval;
}

export interface RecurringProduct {
  id: string;
  externalId: string;
  priceCents: number;
  interval: BillingInterval | null;
}

export interface CreateSubscriptionCustomerInput {
  email: string;
  name: string;
  taxId: string;
  cellphone: string;
  /** Only with Pix (the card page asks for the address itself). */
  address?: {
    zipCode: string;
    street: string;
    number: string;
    complement?: string;
    neighborhood: string;
    city: string;
    state: string;
  };
}

export interface CreateSubscriptionCheckoutInput {
  customerId?: string;
  /** O id da nossa `member_subscriptions`. Repetido = o provedor devolve o mesmo checkout. */
  externalId: string;
  productId: string;
  methods: SubscriptionPaymentMethod[];
  /** Só semestral/anual aceita mais que 1; mandamos sempre 1. */
  maxInstallments?: number;
  retryPolicy?: { maxRetry: number; retryEvery: number };
  completionUrl: string;
  returnUrl?: string;
  metadata?: Record<string, string | number>;
}

export type SubscriptionCheckoutStatus =
  | "pending"
  | "paid"
  | "expired"
  | "cancelled"
  | "refunded"
  | "disputed";

export interface SubscriptionCheckout {
  id: string;
  externalId?: string;
  url: string;
  status: SubscriptionCheckoutStatus;
  amountCents: number;
}

/** `unknown`: status que não conhecemos (nunca tratar como cancelada). */
export type ProviderSubscriptionStatus = "active" | "cancelled" | "unknown";

export interface ProviderSubscription {
  id: string;
  checkoutId?: string;
  /** Cliente dos dados digitados no checkout (é o que o portal aceita). */
  customerId?: string;
  amountCents: number;
  status: ProviderSubscriptionStatus;
  method: SubscriptionPaymentMethod;
  /** Datas sem hora (`"2027-01-12"`). */
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  nextChargeAt?: string;
}

export interface CancelSubscriptionResult {
  /** A assinatura já não estava ativa (cancelar de novo não é erro para nós). */
  alreadyInactive: boolean;
}

export interface SubscriptionGateway {
  createCustomer(input: CreateSubscriptionCustomerInput): Promise<{ id: string }>;
  /** Produto com ciclo pelo `externalId`, ou null. */
  findRecurringProduct(externalId: string): Promise<RecurringProduct | null>;
  createRecurringProduct(input: CreateRecurringProductInput): Promise<RecurringProduct>;
  /** Checkout hospedado; a assinatura nasce quando ele é pago. */
  createSubscriptionCheckout(input: CreateSubscriptionCheckoutInput): Promise<SubscriptionCheckout>;
  getSubscriptionCheckout(checkoutId: string): Promise<SubscriptionCheckout | null>;
  /** Faz o link do checkout parar de aceitar pagamento. */
  deleteSubscriptionCheckout(checkoutId: string): Promise<void>;
  /** Pela assinatura (`subs_`) ou pelo `externalId` do checkout que a criou. */
  getSubscription(
    query: { id: string } | { checkoutExternalId: string }
  ): Promise<ProviderSubscription | null>;
  /** Imediato e irreversível no provedor. */
  cancelSubscription(subscriptionId: string): Promise<CancelSubscriptionResult>;
  /** Link do portal do cliente (trocar cartão, cancelar, pedir reembolso). */
  createCustomerPortalUrl(input: { customerId: string; checkoutId: string }): Promise<string>;
}

/** Evento de assinatura já normalizado (o webhook do provedor vira isto). */
export type SubscriptionEventType =
  | "completed"
  | "renewed"
  | "payment_failed"
  | "cancelled"
  | "plan_changed"
  | "trial_started";

export interface SubscriptionEventPayment {
  id: string;
  amountCents: number;
  /** Taxa do provedor nesta cobrança (ausente se o evento não trouxer). */
  feeCents?: number;
  method?: SubscriptionPaymentMethod;
  /** Status bruto do provedor (`APPROVED`, `PAID`, `FAILED`...). */
  status: string;
  createdAt?: Date;
}

export interface SubscriptionEvent {
  /** Id do evento no provedor (igual nas novas tentativas de entrega). */
  eventId: string;
  type: SubscriptionEventType;
  devMode: boolean;
  subscriptionId: string;
  subscriptionStatus: ProviderSubscriptionStatus;
  checkoutId?: string;
  /** O nosso `member_subscriptions.id`. */
  checkoutExternalId?: string;
  metadata: Record<string, unknown>;
  customerId?: string;
  /** Pagamento mais recente (no `cancelled`, é o último já pago). */
  payment?: SubscriptionEventPayment;
  card?: { lastFour: string; brand: string };
  /** `cancelledDueTo` bruto; ver `parseCancelledDueTo`. */
  cancelledDueTo?: string | null;
  rejectCode?: string;
  canceledAt?: Date;
}
