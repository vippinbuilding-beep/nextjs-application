"use client";

import { Check, CreditCard, Lock, QrCode } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { buildLoginUrl } from "@/lib/auth/login-url";
import { annualSavingsPercent } from "@vippin/core/domain/member-area";
import { formatBRL } from "@vippin/core/domain/money";
import type { BillingInterval } from "@vippin/core/models/member-subscription";
import { Button } from "@vippin/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@vippin/ui/dialog";
import { cn } from "@vippin/ui/lib/utils";

export interface CheckoutPlanItem {
  id: string;
  name: string;
  monthlyCents: number;
  annualCents: number | null;
  benefits: string[];
}

export interface CheckoutDialogProps {
  areaName: string;
  creatorSlug: string;
  plans: CheckoutPlanItem[];
  loggedIn: boolean;
  pixEnabled: boolean;
  /** Preview mode for the creator: allows inspecting options without subscribing. */
  previewOnly?: boolean;
  /** Em recontratação, só o plano atual fica selecionável enquanto o acesso corre. */
  resubscribePlanId?: string | null;
  resubscribeNotice?: string | null;
}

type PaymentMethod = "card" | "pix";

const CHECKOUT_HASH = "#participar";

function isCheckoutHashActive(): boolean {
  return (
    typeof window !== "undefined" && window.location.hash === CHECKOUT_HASH
  );
}

function clearCheckoutHash(): void {
  if (typeof window === "undefined") return;
  if (window.location.hash === CHECKOUT_HASH) {
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
  }
}

/**
 * Modal de checkout da área de membros (plano -> cobrança -> método -> participar).
 * Abre quando a URL tem `#participar` e limpa o hash ao fechar.
 */
export function CheckoutDialog({
  areaName,
  creatorSlug,
  plans,
  loggedIn,
  pixEnabled,
  previewOnly = false,
  resubscribePlanId = null,
  resubscribeNotice = null,
}: CheckoutDialogProps) {
  const [open, setOpen] = useState(isCheckoutHashActive);

  const initialPlanId = useMemo(() => {
    if (
      resubscribePlanId &&
      plans.some((plan) => plan.id === resubscribePlanId)
    ) {
      return resubscribePlanId;
    }
    return plans[0]?.id ?? "";
  }, [plans, resubscribePlanId]);

  const [selectedPlanId, setSelectedPlanId] = useState(initialPlanId);
  const [interval, setBillingInterval] = useState<BillingInterval>("month");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("card");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function syncFromHash() {
      const active = isCheckoutHashActive();
      setOpen(active);
      if (active) {
        setError(null);
      }
    }

    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setError(null);
      clearCheckoutHash();
    }
  }, []);

  const selectedPlan =
    plans.find((plan) => plan.id === selectedPlanId) ?? plans[0] ?? null;

  const isSelectedPlanDisabled =
    !selectedPlan ||
    (resubscribePlanId !== null && selectedPlan.id !== resubscribePlanId);

  const hasAnnual = selectedPlan?.annualCents != null;
  const effectiveInterval: BillingInterval =
    interval === "year" && hasAnnual ? "year" : "month";

  const savings =
    selectedPlan && selectedPlan.annualCents != null
      ? annualSavingsPercent(
          selectedPlan.annualCents,
          selectedPlan.monthlyCents,
        )
      : 0;

  const annualEquivalentMonthlyCents =
    selectedPlan?.annualCents != null
      ? Math.round(selectedPlan.annualCents / 12)
      : null;

  function handlePlanChange(planId: string) {
    setSelectedPlanId(planId);
    setError(null);
    const nextPlan = plans.find((plan) => plan.id === planId);
    if (!nextPlan?.annualCents && interval === "year") {
      setBillingInterval("month");
    }
  }

  async function handleSubscribe() {
    if (previewOnly || !selectedPlan || isSelectedPlanDisabled || pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/member-plans/${selectedPlan.id}/subscribe`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            interval: effectiveInterval,
            method: paymentMethod,
          }),
        },
      );
      const body = (await response.json().catch(() => null)) as {
        checkoutUrl?: string;
        error?: string;
      } | null;
      if (!response.ok || !body?.checkoutUrl) {
        throw new Error(body?.error ?? "Não foi possível abrir o pagamento.");
      }
      window.location.assign(body.checkoutUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível abrir o pagamento.",
      );
      setPending(false);
    }
  }

  if (!selectedPlan) return null;

  const ctaLabel = pending
    ? "Abrindo pagamento..."
    : effectiveInterval === "year" && selectedPlan.annualCents != null
      ? `Participar por ${formatBRL(selectedPlan.annualCents)}/ano`
      : `Participar por ${formatBRL(selectedPlan.monthlyCents)}/mês`;

  const loginHref = buildLoginUrl({
    next: `/@${creatorSlug}/membros${CHECKOUT_HASH}`,
  });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="dark noir noir-glow max-w-xl gap-0 p-0">
        <div className="flex flex-col gap-8 p-6 sm:p-8">
          <DialogHeader className="gap-2 pr-8">
            <DialogTitle className="text-2xl leading-tight tracking-tight sm:text-3xl">
              {areaName}
            </DialogTitle>
            <DialogDescription className="text-base leading-relaxed">
              {resubscribeNotice ?? "Escolha o plano e a forma de pagamento."}
            </DialogDescription>
          </DialogHeader>

          {plans.length > 1 && (
            <fieldset className="flex flex-col">
              <legend className="mb-3 text-base font-semibold">Plano</legend>
              <div className="flex flex-col gap-3">
                {plans.map((plan) => {
                  const disabled =
                    resubscribePlanId !== null && plan.id !== resubscribePlanId;
                  return (
                    <label
                      key={plan.id}
                      className={cn(
                        OPTION_CLASS,
                        "items-center gap-4 px-5 py-4",
                        disabled && DISABLED_CLASS,
                      )}
                    >
                      <input
                        type="radio"
                        name="checkout-plan"
                        value={plan.id}
                        checked={selectedPlan.id === plan.id}
                        disabled={disabled || pending}
                        onChange={() => handlePlanChange(plan.id)}
                        className="sr-only"
                      />
                      <RadioDot />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-base font-semibold">
                          {plan.name}
                        </span>
                        {disabled && (
                          <span className="text-muted-foreground text-sm">
                            Disponível quando seu acesso atual acabar.
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-base font-semibold tabular-nums">
                        {formatBRL(plan.monthlyCents)}/mês
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}

          <fieldset className="flex flex-col">
            <legend className="mb-3 text-base font-semibold">Cobrança</legend>
            <div className="grid grid-cols-2 gap-3">
              <label className={cn(OPTION_CLASS, "flex-col gap-3 p-5")}>
                <input
                  type="radio"
                  name="checkout-interval"
                  value="month"
                  checked={effectiveInterval === "month"}
                  disabled={pending}
                  onChange={() => {
                    setBillingInterval("month");
                    setError(null);
                  }}
                  className="sr-only"
                />
                <span className="flex items-center gap-2.5">
                  <RadioDot />
                  <span className="text-base font-medium">Mensal</span>
                </span>
                <span className="flex flex-col gap-1">
                  <span className="text-xl font-semibold tracking-tight tabular-nums sm:text-3xl">
                    {formatBRL(selectedPlan.monthlyCents)}
                    <span className="text-muted-foreground text-base font-normal">
                      /mês
                    </span>
                  </span>
                  <span className="text-muted-foreground text-sm">
                    Cobrado todo mês
                  </span>
                </span>
              </label>

              <label
                className={cn(
                  OPTION_CLASS,
                  "relative flex-col gap-3 p-5",
                  !hasAnnual && DISABLED_CLASS,
                )}
              >
                <input
                  type="radio"
                  name="checkout-interval"
                  value="year"
                  checked={effectiveInterval === "year"}
                  disabled={!hasAnnual || pending}
                  onChange={() => {
                    setBillingInterval("year");
                    setError(null);
                  }}
                  className="sr-only"
                />
                {hasAnnual && savings > 0 && (
                  <span className="noir-badge bg-secondary text-secondary-foreground absolute -top-3.5 right-4 whitespace-nowrap rounded-full px-3 py-1.5 text-xs leading-none font-semibold">
                    Economize {savings}%
                  </span>
                )}
                <span className="flex items-center gap-2.5">
                  <RadioDot />
                  <span className="text-base font-medium">Anual</span>
                </span>
                {hasAnnual &&
                annualEquivalentMonthlyCents !== null &&
                selectedPlan.annualCents !== null ? (
                  <span className="flex flex-col gap-1">
                    <span className="text-xl font-semibold tracking-tight tabular-nums sm:text-3xl">
                      {formatBRL(annualEquivalentMonthlyCents)}
                      <span className="text-muted-foreground text-base font-normal">
                        /mês
                      </span>
                    </span>
                    <span className="text-muted-foreground text-sm tabular-nums">
                      {formatBRL(selectedPlan.annualCents)} cobrado por ano
                    </span>
                  </span>
                ) : (
                  <span className="text-muted-foreground text-sm">
                    Indisponível neste plano
                  </span>
                )}
              </label>
            </div>
          </fieldset>

          {selectedPlan.benefits.length > 0 && (
            <ul
              aria-label="Benefícios do plano"
              className="flex flex-col gap-2.5 text-base"
            >
              {selectedPlan.benefits.map((line, index) => (
                <li key={index} className="flex items-start gap-3">
                  <Check
                    className="text-muted-foreground mt-1 size-4 shrink-0"
                    aria-hidden
                  />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          )}

          <fieldset className="flex flex-col">
            <legend className="mb-3 text-base font-semibold">Pagamento</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={cn(OPTION_CLASS, "items-center gap-3.5 p-4")}>
                <input
                  type="radio"
                  name="checkout-payment-method"
                  value="card"
                  checked={paymentMethod === "card"}
                  disabled={pending}
                  onChange={() => setPaymentMethod("card")}
                  className="sr-only"
                />
                <span className="bg-background flex size-11 shrink-0 items-center justify-center rounded-xl">
                  <CreditCard className="size-5" aria-hidden />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-base font-semibold">Cartão</span>
                </span>
                <RadioDot />
              </label>

              <label
                className={cn(
                  OPTION_CLASS,
                  "items-center gap-3.5 p-4",
                  !pixEnabled && DISABLED_CLASS,
                )}
              >
                <input
                  type="radio"
                  name="checkout-payment-method"
                  value="pix"
                  checked={paymentMethod === "pix"}
                  disabled={!pixEnabled || pending}
                  onChange={() => setPaymentMethod("pix")}
                  className="sr-only"
                />
                <span className="bg-background flex size-11 shrink-0 items-center justify-center rounded-xl">
                  <QrCode className="size-5" aria-hidden />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-base font-semibold">
                    Pix Automático
                  </span>
                  {!pixEnabled && (
                    <span className="text-muted-foreground text-sm">
                      Em breve
                    </span>
                  )}
                </span>
                <RadioDot />
              </label>
            </div>
          </fieldset>

          <div className="flex flex-col gap-4">
            {error && (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            )}

            {previewOnly ? (
              <Button
                type="button"
                size="lg"
                className="h-14 w-full text-base"
                disabled
              >
                Isso é uma prévia
              </Button>
            ) : !loggedIn ? (
              <Button asChild size="lg" className="h-14 w-full text-base">
                <Link href={loginHref}>Entrar para participar</Link>
              </Button>
            ) : (
              <Button
                type="button"
                size="lg"
                className="h-14 w-full text-base"
                disabled={pending || isSelectedPlanDisabled}
                onClick={() => void handleSubscribe()}
              >
                {ctaLabel}
              </Button>
            )}

            <p className="text-muted-foreground flex items-center justify-center gap-2 text-sm">
              <Lock className="size-3.5 shrink-0" aria-hidden />
              Pagamento seguro pela AbacatePay. Cancele quando quiser.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Opção escolhível (rádio nativo escondido dentro do label). */
const OPTION_CLASS = cn(
  "noir-option group border-border bg-card flex cursor-pointer rounded-2xl border outline-none",
  "transition-[background-color,border-color] duration-200 ease-spring hover:border-foreground/40",
  "has-focus-visible:ring-ring/30 has-focus-visible:ring-4",
  "has-checked:border-foreground has-checked:bg-muted",
);

const DISABLED_CLASS = "cursor-not-allowed opacity-55 hover:border-border";

/** Bolinha do rádio: acende quando o input do mesmo label está marcado. */
function RadioDot() {
  return (
    <span
      aria-hidden
      className="border-input group-has-checked:border-foreground flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors"
    >
      <span className="bg-foreground size-2.5 scale-0 rounded-full transition-transform duration-200 ease-spring group-has-checked:scale-100" />
    </span>
  );
}
