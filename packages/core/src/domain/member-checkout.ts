import type { BillingInterval } from "../models/member-subscription";
import { isValidBrPhone, isValidBrState, isValidCep, isValidCpfOrCnpj, onlyDigits } from "./br-documents";
import { annualSavingsPercent } from "./member-area";
import { isBillingInterval } from "./member-subscription";

export type CheckoutMode = "buy" | "resubscribe" | "member" | "owner" | "draft" | "unavailable";
export interface CheckoutPlanOption {
  planId: string;
  name: string;
  benefits: string[];
  monthlyCents: number;
  annualCents: number | null;
  annualSavingsPercent: number;
  disabledReason: string | null;
}

interface CheckoutSelection {
  planId: string;
  interval: BillingInterval;
}

export interface CheckoutOptions {
  mode: CheckoutMode;
  plans: CheckoutPlanOption[];
  initial: CheckoutSelection | null;
  lowestMonthlyCents: number | null;
  requiresLogin: boolean;
}

export function benefitLines(benefits: string | null): string[] {
  return (benefits ?? "").split("\n").map(line => line.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
}

interface CheckoutInput {
  // Active plans in display order from getActiveMemberPlans.
  plans: readonly {
    id: string;
    name: string;
    benefits: string | null;
    price_cents: number;
    annual_price_cents: number | null;
  }[];
  isLoggedIn: boolean;
  isDraft: boolean;
  isOwner: boolean;
  isMember: boolean;
  canResubscribe: boolean;
  currentPlanId?: string | null;
}

function checkoutMode(input: CheckoutInput): CheckoutMode {
  if (input.isDraft) return "draft";
  if (input.isOwner) return "owner";
  if (input.isMember && !input.canResubscribe) return "member";
  if (!input.plans.length) return "unavailable";
  return input.canResubscribe ? "resubscribe" : "buy";
}

export function buildCheckoutOptions(input: CheckoutInput): CheckoutOptions {
  const mode = checkoutMode(input);
  const offered = mode === "buy" || mode === "resubscribe" ? input.plans : [];
  const plans = offered.map(plan => ({
    planId: plan.id,
    name: plan.name,
    benefits: benefitLines(plan.benefits),
    monthlyCents: plan.price_cents,
    annualCents: plan.annual_price_cents,
    annualSavingsPercent: plan.annual_price_cents === null ? 0 : annualSavingsPercent(plan.annual_price_cents, plan.price_cents),
    disabledReason: mode === "resubscribe" && plan.id !== input.currentPlanId
      ? "Disponível quando seu acesso atual acabar." : null,
  }));
  const available = plans.filter(plan => !plan.disabledReason);
  return {
    mode,
    plans,
    requiresLogin: mode === "buy" && !input.isLoggedIn,
    initial: available.length ? { planId: available[0].planId, interval: "month" } : null,
    lowestMonthlyCents: available.length ? Math.min(...available.map(plan => plan.monthlyCents)) : null,
  };
}

export function formatCheckoutParam({ planId, interval }: CheckoutSelection): string {
  return planId + "." + interval;
}

export function parseCheckoutParam(value: unknown, plans: readonly CheckoutPlanOption[]): CheckoutSelection | null {
  if (typeof value !== "string") return null;
  const parts = value.split(".");
  const [planId, interval] = parts;
  if (parts.length !== 2 || !isBillingInterval(interval)) return null;
  const plan = plans.find(item => item.planId === planId);
  if (!plan || plan.disabledReason || (interval === "year" && plan.annualCents === null)) return null;
  return { planId, interval };
}

export function resolveSubscribeMethod(method: unknown, pixEnabled: boolean): "card" | "pix" {
  if (method === undefined || method === "card") return "card";
  if (method !== "pix") throw new Error("Escolha uma forma de pagamento válida.");
  if (!pixEnabled) throw new Error("Pix Automático ainda não está disponível.");
  return "pix";
}

export function canReuseCheckout(
  pending: {
    abacate_customer_id: string | null;
    plan_id: string;
    interval: string;
    amount_cents: number;
    checkout_method: string;
    checkout_url: string | null;
    checkout_expires_at: string | null;
  },
  request: { customerId: string; planId: string; interval: BillingInterval; priceCents: number; method: "card" | "pix" },
  now = Date.now()
): boolean {
  return (
    !!request.customerId &&
    pending.abacate_customer_id === request.customerId &&
    pending.plan_id === request.planId &&
    pending.interval === request.interval &&
    pending.checkout_method === request.method &&
    pending.amount_cents === request.priceCents &&
    !!pending.checkout_url &&
    !!pending.checkout_expires_at &&
    new Date(pending.checkout_expires_at).getTime() > now
  );
}

export interface SubscriptionBillingAddress {
  postalCode: string;
  street: string;
  number: string;
  complement?: string;
  district: string;
  city: string;
  state: string;
}

/**
 * Buyer data sent to the provider. The address only goes with Pix: on card
 * the hosted page asks for it anyway (3DS), so we don't ask twice.
 */
export type SubscriptionBilling = {
  name: string;
  document: string;
  phone: string;
} & Partial<SubscriptionBillingAddress>;

export function parseSubscriptionBilling(input: unknown, method: "card" | "pix"): SubscriptionBilling {
  const fields = input && typeof input === "object" ? input as Record<string, unknown> : {};
  function read(key: keyof SubscriptionBilling & string): string {
    const value = fields[key];
    return typeof value === "string" ? value.trim() : "";
  }

  const name = read("name");
  const document = read("document");
  const phone = read("phone");
  const postalCode = read("postalCode");
  const street = read("street");
  const number = read("number");
  const complement = read("complement");
  const district = read("district");
  const city = read("city");
  const state = read("state").toUpperCase();

  if (name.length < 3 || name.length > 120) throw new Error("Informe o nome completo.");
  if (onlyDigits(document) !== document || !isValidCpfOrCnpj(document)) {
    throw new Error("CPF ou CNPJ inválido.");
  }
  if (onlyDigits(phone) !== phone || !isValidBrPhone(phone)) {
    throw new Error("Telefone inválido (DDD + número).");
  }
  if (method === "card") return { name, document, phone };
  if (onlyDigits(postalCode) !== postalCode || !isValidCep(postalCode)) throw new Error("CEP inválido.");
  if (street.length < 2 || street.length > 120) throw new Error("Informe a rua.");
  if (!number || number.length > 20) throw new Error("Informe o número (ou S/N).");
  if ((fields.complement !== undefined && typeof fields.complement !== "string") || complement.length > 120) {
    throw new Error("Informe um complemento de até 120 caracteres.");
  }
  if (district.length < 2 || district.length > 120) throw new Error("Informe o bairro.");
  if (city.length < 2 || city.length > 120) throw new Error("Informe a cidade.");
  if (!isValidBrState(state)) throw new Error("Informe a UF.");

  return { name, document, phone, postalCode, street, number, ...(complement ? { complement } : {}), district, city, state };
}
