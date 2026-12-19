import "server-only";

import type { Order } from "@vippin/core/models/order";
import { announceSale } from "@/lib/alerts/sale-alert";
import { notifyOwnersOfOrderSale } from "@/lib/notifications/owner-sales";
import { onPhysicalOrderPaid } from "@/lib/payments/escrow";
import { getOrderRepository, getPaymentGateway } from "@vippin/supabase/factories/payment-factory";

/**
 * Confirms an order against the payment provider and, if paid, runs the
 * post-payment side effects exactly once: open the escrow and the pending
 * shipment (only physical products exist). Creator
 * repasses are withdrawn manually by the creator (see `withdrawCreatorPayout`).
 *
 * This is intentionally idempotent and safe to call from BOTH the webhook and
 * the buyer's status poll — the `pending -> paid` transition is atomic. It
 * never trusts the caller's word that a payment happened; it always re-checks
 * the charge status with the gateway before granting anything.
 */
export async function finalizeOrder(orderId: string): Promise<Order | null> {
  const orders = getOrderRepository();
  const gateway = getPaymentGateway();

  const order = await orders.getById(orderId);
  if (!order) return null;

  if (order.status !== "pending") return order;
  if (!order.abacateChargeId) return order;

  const status = await gateway.getPixChargeStatus(order.abacateChargeId);

  if (status === "expired" || status === "cancelled") {
    return orders.update(orderId, { status: "expired" });
  }
  if (status === "refunded") {
    return orders.update(orderId, { status: "refunded" });
  }
  if (status !== "paid") {
    return order;
  }

  const paidOrder = await orders.transitionToPaid(orderId);
  if (!paidOrder) return orders.getById(orderId);

  // Team's Discord sales channel and the owners' in-app "plim plim"
  // (platform_sale); both run once per order (atomic transition above).
  await Promise.all([announceSale(paidOrder), notifyOwnersOfOrderSale(paidOrder)]);

  // Physical product: enter escrow and wait for the creator to ship (see
  // lib/payments/escrow.ts). Digital products no longer exist; a legacy order
  // without shipping only records the payment.
  if (paidOrder.shippingMode) {
    return (await onPhysicalOrderPaid(paidOrder)) ?? paidOrder;
  }

  return paidOrder;
}
