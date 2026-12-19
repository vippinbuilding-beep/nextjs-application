import { formatBRL } from "@vippin/core/domain/money";
import type { BillingInterval } from "@vippin/core/models/member-subscription";

import {
  toAddressPayload,
  validateAddressForm,
  type AddressFormValue,
  type AddressPayload,
} from "@/lib/shipping/address-form";

export type CheckoutStep = "plan" | "billing";

export type CheckoutPaymentMethod = "card" | "pix";

export type SubscribeBilling =
  | AddressPayload
  | Pick<AddressPayload, "name" | "document" | "phone">;

export interface SubscribeRequestBody {
  interval: BillingInterval;
  method: CheckoutPaymentMethod;
  billing: SubscribeBilling;
}

/**
 * The address is collected only for Pix: with it the provider's page skips
 * straight to the QR. On card that page asks for the address anyway (3DS).
 */
export function checkoutNeedsAddress(method: CheckoutPaymentMethod): boolean {
  return method === "pix";
}

export type BuildSubscribeRequestResult =
  | { ok: true; body: SubscribeRequestBody }
  | { ok: false; error: string };

export interface CheckoutSummary {
  planName: string;
  intervalLabel: string;
  priceLabel: string;
  methodLabel: string;
}

export interface CheckoutPrimaryAction {
  kind: "login" | "continue" | "submit" | "preview";
  label: string;
  disabled: boolean;
}

/**
 * Resolves the next modal step when the primary action is triggered.
 * Logged-in buyers and creators in preview advance from "plan" to "billing";
 * visitors stay on "plan" (they must sign in first).
 */
export function checkoutStepAfterSubmit(input: {
  step: CheckoutStep;
  loggedIn: boolean;
  previewOnly: boolean;
  planDisabled: boolean;
}): CheckoutStep {
  if (input.step === "plan") {
    if (input.planDisabled) return "plan";
    if (!input.loggedIn && !input.previewOnly) return "plan";
    return "billing";
  }
  return "billing";
}

/**
 * Validates the buyer's billing fields and builds the POST payload for
 * `/api/member-plans/{planId}/subscribe`. Never includes email (the server
 * uses the signed-in account's email).
 */
export function buildSubscribeRequest(
  interval: BillingInterval,
  method: CheckoutPaymentMethod,
  value: AddressFormValue,
): BuildSubscribeRequestResult {
  const error = validateAddressForm(value, {
    address: checkoutNeedsAddress(method),
  });
  if (error) {
    return { ok: false, error };
  }
  const payload = toAddressPayload(value);
  return {
    ok: true,
    body: {
      interval,
      method,
      billing: checkoutNeedsAddress(method)
        ? payload
        : { name: payload.name, document: payload.document, phone: payload.phone },
    },
  };
}

/** Builds the one-line subscription summary shown on the billing step. */
export function formatCheckoutSummary(
  plan: { name: string; monthlyCents: number; annualCents: number | null },
  interval: BillingInterval,
  method: CheckoutPaymentMethod,
): CheckoutSummary {
  const effectiveInterval: BillingInterval =
    interval === "year" && plan.annualCents != null ? "year" : "month";
  const priceLabel =
    effectiveInterval === "year" && plan.annualCents != null
      ? `${formatBRL(plan.annualCents)}/ano`
      : `${formatBRL(plan.monthlyCents)}/mês`;

  return {
    planName: plan.name,
    intervalLabel: effectiveInterval === "year" ? "Anual" : "Mensal",
    priceLabel,
    methodLabel: method === "pix" ? "Pix Automático" : "Cartão de crédito",
  };
}

/** Resolves the primary CTA variant, label, and disabled state for each step. */
export function resolveCheckoutPrimaryAction(input: {
  step: CheckoutStep;
  loggedIn: boolean;
  previewOnly: boolean;
  pending: boolean;
  planDisabled: boolean;
}): CheckoutPrimaryAction {
  if (input.step === "plan") {
    if (!input.loggedIn && !input.previewOnly) {
      return {
        kind: "login",
        label: "Entrar para participar",
        disabled: false,
      };
    }
    return {
      kind: "continue",
      label: "Continuar",
      disabled: input.planDisabled,
    };
  }

  if (input.previewOnly) {
    return {
      kind: "preview",
      label: "Isso é uma prévia",
      disabled: true,
    };
  }

  return {
    kind: "submit",
    label: input.pending ? "Abrindo pagamento..." : "Ir para o pagamento",
    disabled: input.pending || input.planDisabled,
  };
}
