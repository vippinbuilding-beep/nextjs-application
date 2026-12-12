/** Mensal ou anual. Espelha `member_subscriptions_interval_valid`. */
export type BillingInterval = "month" | "year";

/**
 * `pendente`: checkout criado, ainda sem pagamento.
 * `ativa`: pago e em dia.
 * `inadimplente`: a cobrança falhou e a AbacatePay está tentando de novo.
 * `cancelada`: não cobra mais (o acesso pode seguir até o fim do período pago).
 * `expirada`: checkout não pago, ou o período acabou sem renovar.
 */
export type MemberSubscriptionStatus =
  | "pendente"
  | "ativa"
  | "inadimplente"
  | "cancelada"
  | "expirada";

export type MemberSubscriptionCanceledBy = "membro" | "criador" | "sistema" | "abacatepay";

export interface MemberSubscription {
  id: string;
  membershipId?: string;
  areaId: string;
  planId: string;
  productId: string;
  userId: string;
  creatorId: string;
  interval: BillingInterval;
  /** Valor travado na contratação (mudar o preço do plano não muda este). */
  amountCents: number;
  status: MemberSubscriptionStatus;
  abacateCheckoutId?: string;
  abacateSubscriptionId?: string;
  abacateCustomerId?: string;
  checkoutUrl?: string;
  checkoutExpiresAt?: Date;
  /** Fim do período pago (o acesso vai até aqui). */
  currentPeriodEnd?: Date;
  /** Só para exibir ("Visa final 4242"); o cartão fica na AbacatePay. */
  cardBrand?: string;
  cardLastFour?: string;
  cancelReason?: string;
  canceledBy?: MemberSubscriptionCanceledBy;
  canceledAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type MembershipChargeStatus = "paid" | "refunded" | "disputed";

export type MembershipChargeDisputeStatus = "none" | "open" | "won" | "lost";

export type MembershipChargePaymentMethod = "card" | "pix";

/** Um ciclo pago da assinatura (o 1º pagamento ou uma renovação). */
export interface MembershipCharge {
  id: string;
  subscriptionId: string;
  membershipId?: string;
  areaId: string;
  creatorId: string;
  userId: string;
  abacatePaymentId: string;
  paymentMethod: MembershipChargePaymentMethod;
  amountCents: number;
  /** Taxa da AbacatePay (`platformFee` do pagamento). */
  gatewayFeeCents: number;
  /** Taxa da Vippin. */
  platformFeeCents: number;
  creatorNetCents: number;
  periodStart?: Date;
  periodEnd?: Date;
  status: MembershipChargeStatus;
  paidAt: Date;
  /** Quando entra no saldo do criador (D+30 no cartão). */
  fundsAvailableAt: Date;
  disputeStatus: MembershipChargeDisputeStatus;
  transferStatus: "pending" | "held" | "sent" | "refunded" | "failed";
  refundedAt?: Date;
  createdAt: Date;
}
