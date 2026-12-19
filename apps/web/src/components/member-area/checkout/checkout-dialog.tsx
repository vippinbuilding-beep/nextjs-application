"use client";

import { Check, CreditCard, Lock, QrCode } from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  AddressFields,
  EMPTY_ADDRESS,
  type AddressFormValue,
} from "@/components/shipping/address-fields";
import { buildLoginUrl } from "@/lib/auth/login-url";
import {
  buildSubscribeRequest,
  checkoutNeedsAddress,
  checkoutStepAfterSubmit,
  formatCheckoutSummary,
  resolveCheckoutPrimaryAction,
  type CheckoutPaymentMethod,
  type CheckoutStep,
} from "@/lib/member-area/checkout-flow";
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
  /** Preview mode for the creator: allows inspecting both steps without subscribing. */
  previewOnly?: boolean;
  /** During resubscription, only the current plan stays selectable while access lasts. */
  resubscribePlanId?: string | null;
  resubscribeNotice?: string | null;
}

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
 * Member area checkout modal (step 1: plan/interval/method -> step 2: buyer
 * billing details -> redirect to AbacatePay checkout).
 * Opens when the URL hash is `#participar` and clears the hash on close.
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
  const [step, setStep] = useState<CheckoutStep>("plan");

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
  const [paymentMethod, setPaymentMethod] =
    useState<CheckoutPaymentMethod>("card");
  // Kept in React state only — never persisted to localStorage or sessionStorage.
  const [billing, setBilling] = useState<AddressFormValue>(EMPTY_ADDRESS);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function syncFromHash() {
      const active = isCheckoutHashActive();
      setOpen(active);
      setStep("plan");
      setError(null);
    }

    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [step]);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setStep("plan");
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
  const effectiveMethod: CheckoutPaymentMethod = pixEnabled
    ? paymentMethod
    : "card";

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

  function handleContinue() {
    setError(null);
    const nextStep = checkoutStepAfterSubmit({
      step,
      loggedIn,
      previewOnly,
      planDisabled: isSelectedPlanDisabled,
    });
    setStep(nextStep);
  }

  function handleBack() {
    if (pending) return;
    setError(null);
    setStep("plan");
  }

  async function handleSubscribe() {
    if (previewOnly || !selectedPlan || isSelectedPlanDisabled || pending) {
      return;
    }

    const request = buildSubscribeRequest(
      effectiveInterval,
      effectiveMethod,
      billing,
    );
    if (!request.ok) {
      setError(request.error);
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
          body: JSON.stringify(request.body),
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

  function handleBillingSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleSubscribe();
  }

  if (!selectedPlan) return null;

  const primaryAction = resolveCheckoutPrimaryAction({
    step,
    loggedIn,
    previewOnly,
    pending,
    planDisabled: isSelectedPlanDisabled,
  });

  const summary = formatCheckoutSummary(
    selectedPlan,
    effectiveInterval,
    effectiveMethod,
  );

  const loginHref = buildLoginUrl({
    next: `/@${creatorSlug}/membros${CHECKOUT_HASH}`,
  });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        ref={contentRef}
        className="dark noir noir-glow max-h-[min(90dvh,820px)] max-w-xl gap-0 overflow-y-auto p-0"
      >
        {step === "plan" ? (
          <div className="flex flex-col gap-8 p-5 sm:p-8">
            <DialogHeader className="gap-2 pr-8">
              <DialogTitle className="text-2xl leading-tight tracking-tight sm:text-3xl">
                {areaName}
              </DialogTitle>
              <DialogDescription className="text-base leading-relaxed text-balance">
                {resubscribeNotice ?? "Escolha o plano e a forma de pagamento."}
              </DialogDescription>
            </DialogHeader>

            {plans.length > 1 && (
              <fieldset className="flex flex-col">
                <legend className="mb-3 text-base font-semibold">Plano</legend>
                <div className="flex flex-col gap-3">
                  {plans.map((plan) => {
                    const disabled =
                      resubscribePlanId !== null &&
                      plan.id !== resubscribePlanId;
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
                <label className={cn(OPTION_CLASS, "flex-col gap-3 p-4 sm:p-5")}>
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
                    "relative flex-col gap-3 p-4 sm:p-5",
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
                    <span className="text-pretty">{line}</span>
                  </li>
                ))}
              </ul>
            )}

            <fieldset className="flex flex-col">
              <legend className="mb-3 text-base font-semibold">
                Pagamento
              </legend>
              <div className="grid gap-3">
                <label className={cn(OPTION_CLASS, "items-center gap-3.5 p-4")}>
                  <input
                    type="radio"
                    name="checkout-payment-method"
                    value="card"
                    checked={effectiveMethod === "card"}
                    disabled={pending}
                    onChange={() => setPaymentMethod("card")}
                    className="sr-only"
                  />
                  <span className="bg-background flex size-11 shrink-0 items-center justify-center rounded-xl">
                    <CreditCard className="size-5" aria-hidden />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-base font-semibold">
                      Cartão de crédito
                    </span>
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
                    checked={effectiveMethod === "pix"}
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
              {primaryAction.kind === "login" ? (
                <Button asChild size="lg" className="h-14 w-full text-base">
                  <Link href={loginHref}>{primaryAction.label}</Link>
                </Button>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  className="h-14 w-full text-base"
                  disabled={primaryAction.disabled}
                  onClick={handleContinue}
                >
                  {primaryAction.label}
                </Button>
              )}

              <p className="text-muted-foreground flex items-center justify-center gap-2 text-center text-sm text-pretty">
                <Lock className="size-3.5 shrink-0" aria-hidden />
                Pagamento seguro pela AbacatePay. Cancele quando quiser.
              </p>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleBillingSubmit}
            noValidate
            className="flex flex-col gap-6 p-5 sm:p-8"
          >
            <DialogHeader className="gap-2 pr-8">
              <DialogTitle className="text-2xl leading-tight tracking-tight sm:text-3xl">
                Seus dados
              </DialogTitle>
              <DialogDescription className="text-base leading-relaxed text-pretty">
                {checkoutNeedsAddress(effectiveMethod)
                  ? "Preencha uma vez aqui e o QR do Pix abre direto, sem pedir de novo."
                  : "Depois você digita o cartão e o endereço na página segura da AbacatePay."}
              </DialogDescription>
            </DialogHeader>

            <AddressFields
              idPrefix="member-checkout-billing"
              value={billing}
              onChange={(next) => {
                setBilling(next);
                if (error) setError(null);
              }}
              disabled={pending}
              showAddress={checkoutNeedsAddress(effectiveMethod)}
              className="gap-4"
              labelClassName="text-foreground text-base leading-snug font-medium"
              inputClassName={NOIR_INPUT_CLASS}
            />

            <div className="flex flex-col gap-4 pt-1">
              <div
                aria-label="Resumo da assinatura"
                className="border-border bg-background flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-2xl border px-4 py-3.5 text-base"
              >
                <span className="text-foreground font-semibold">
                  {summary.planName}
                </span>
                <span className="text-foreground/80 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm sm:text-base">
                  <span>{summary.intervalLabel}</span>
                  <span>{summary.methodLabel}</span>
                  <span className="text-foreground font-semibold tabular-nums">
                    {summary.priceLabel}
                  </span>
                </span>
              </div>

              {error && (
                <p
                  className="text-destructive text-base font-medium text-pretty"
                  role="alert"
                >
                  {error}
                </p>
              )}

              <div className="flex flex-col-reverse gap-3 sm:flex-row">
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  className="text-foreground h-12 w-full text-base sm:h-14 sm:w-auto sm:px-6"
                  disabled={pending}
                  onClick={handleBack}
                >
                  Voltar
                </Button>
                <Button
                  type={primaryAction.kind === "submit" ? "submit" : "button"}
                  size="lg"
                  className="h-14 w-full text-base sm:flex-1"
                  disabled={primaryAction.disabled}
                >
                  {primaryAction.label}
                </Button>
              </div>

              <p className="text-muted-foreground flex items-center justify-center gap-2 text-center text-sm text-pretty">
                <Lock className="size-3.5 shrink-0" aria-hidden />
                Pagamento seguro pela AbacatePay. Cancele quando quiser.
              </p>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Selectable option (native radio hidden inside the label). */
const OPTION_CLASS = cn(
  "noir-option group border-border bg-card flex cursor-pointer rounded-2xl border outline-none",
  "transition-[background-color,border-color] duration-200 ease-spring hover:border-foreground/40",
  "has-focus-visible:ring-ring/30 has-focus-visible:ring-4",
  "has-checked:border-foreground has-checked:bg-muted",
);

const NOIR_INPUT_CLASS = cn(
  "bg-background border-input text-foreground placeholder:text-muted-foreground/70",
  "h-12 rounded-xl px-4 text-base shadow-none md:text-base",
  "hover:border-foreground/45 focus-visible:border-foreground/75 focus-visible:ring-ring/25",
);

const DISABLED_CLASS = "cursor-not-allowed opacity-55 hover:border-border";

/** Radio indicator dot that highlights when its sibling input is checked. */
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
