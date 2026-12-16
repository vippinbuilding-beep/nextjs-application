"use client";

import Link from "next/link";
import { useState } from "react";

import { buildLoginUrl } from "@/lib/auth/login-url";
import { annualSavingsPercent } from "@vippin/core/domain/member-area";
import { formatBRL } from "@vippin/core/domain/money";
import type { BillingInterval } from "@vippin/core/models/member-subscription";
import { Button } from "@vippin/ui/button";

interface SubscribePlanButtonsProps {
  planId: string;
  monthlyCents: number;
  annualCents: number | null;
  /** Sem sessão, os botões levam ao login e voltam para esta página. */
  loggedIn: boolean;
  returnPath: string;
}

/**
 * Assinar um plano: pede o checkout ao servidor e leva para a página de
 * pagamento da AbacatePay (o cartão é digitado lá).
 */
export function SubscribePlanButtons({
  planId,
  monthlyCents,
  annualCents,
  loggedIn,
  returnPath,
}: SubscribePlanButtonsProps) {
  const [pending, setPending] = useState<BillingInterval | null>(null);
  const [error, setError] = useState<string | null>(null);
  const savings = annualCents ? annualSavingsPercent(annualCents, monthlyCents) : 0;

  if (!loggedIn) {
    return (
      <div className="flex flex-col gap-2">
        <Button asChild className="w-full" variant="secondary">
          <Link href={buildLoginUrl({ next: returnPath })}>Entrar para assinar</Link>
        </Button>
      </div>
    );
  }

  async function subscribe(interval: BillingInterval) {
    if (pending) return;
    setPending(interval);
    setError(null);
    try {
      const response = await fetch(`/api/member-plans/${planId}/subscribe`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ interval }),
      });
      const body = (await response.json().catch(() => null)) as
        | { checkoutUrl?: string; error?: string }
        | null;
      if (!response.ok || !body?.checkoutUrl) {
        throw new Error(body?.error ?? "Não foi possível abrir o pagamento.");
      }
      window.location.assign(body.checkoutUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível abrir o pagamento.");
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        className="w-full"
        variant="secondary"
        onClick={() => void subscribe("month")}
        disabled={pending !== null}
      >
        {pending === "month" ? "Abrindo pagamento..." : `Assinar por ${formatBRL(monthlyCents)}/mês`}
      </Button>
      {annualCents !== null && (
        <Button
          type="button"
          className="w-full"
          variant="outline"
          onClick={() => void subscribe("year")}
          disabled={pending !== null}
        >
          {pending === "year"
            ? "Abrindo pagamento..."
            : `${formatBRL(annualCents)}/ano${savings > 0 ? ` (economize ${savings}%)` : ""}`}
        </Button>
      )}
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
