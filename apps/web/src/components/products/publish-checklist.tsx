"use client";

import { Check, ExternalLink } from "lucide-react";
import Link from "next/link";

import { ProhibitedItemsList, SellerTermsCard } from "@/components/shipping/seller-terms-card";
import { Loading } from "@vippin/ui/loading";
import { cn } from "@vippin/ui/lib/utils";
import { PAYOUT_DETAILS_HREF } from "@/lib/profile/payout-details";

interface PublishChecklistProps {
  /** Null while loading. */
  payoutReady: boolean | null;
  shipFromReady: boolean | null;
  onTermsAcceptedChange: (accepted: boolean | null) => void;
  disabled?: boolean;
}

/**
 * "Antes de publicar": o que o criador precisa ter para vender, no fim do
 * formulário. Os links abrem em outra aba para não perder o que já foi
 * digitado; o formulário confere de novo quando a aba volta ao foco.
 */
export function PublishChecklist({
  payoutReady,
  shipFromReady,
  onTermsAcceptedChange,
  disabled,
}: PublishChecklistProps) {
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-2">
        <RequirementRow
          done={payoutReady}
          title="Dados para receber"
          description="Nome completo, data de nascimento e chave PIX."
          href={PAYOUT_DETAILS_HREF}
          action="Preencher"
        />
        <RequirementRow
          done={shipFromReady}
          title="Endereço de remetente"
          description="De onde o pacote sai. Aparece na etiqueta."
          href="/painel/envios"
          action="Cadastrar"
        />
      </ul>

      <SellerTermsCard onAcceptedChange={onTermsAcceptedChange} disabled={disabled} />

      <details className="group">
        <summary className="text-muted-foreground hover:text-foreground cursor-pointer text-xs font-medium">
          Ver itens proibidos
        </summary>
        <div className="mt-2">
          <ProhibitedItemsList />
        </div>
      </details>
    </div>
  );
}

function RequirementRow({
  done,
  title,
  description,
  href,
  action,
}: {
  done: boolean | null;
  title: string;
  description: string;
  href: string;
  action: string;
}) {
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-xl border p-3",
        done ? "border-border bg-background" : "border-dashed border-border bg-muted/50"
      )}
    >
      {done === null ? (
        <span className="flex size-7 shrink-0 items-center justify-center">
          <Loading />
        </span>
      ) : done ? (
        <span className="bg-success/15 text-success flex size-7 shrink-0 items-center justify-center rounded-full">
          <Check className="size-4" aria-hidden />
        </span>
      ) : (
        <span aria-hidden className="border-primary size-7 shrink-0 rounded-full border-2 border-dashed" />
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-semibold">
          {title}
          {done && <span className="sr-only"> (feito)</span>}
        </span>
        {!done && <span className="text-muted-foreground text-xs">{description}</span>}
      </span>
      {done === false && (
        <Link
          href={href}
          target="_blank"
          className="text-link inline-flex shrink-0 items-center gap-1 text-sm font-semibold"
        >
          {action}
          <ExternalLink className="size-3.5" aria-hidden />
          <span className="sr-only">(abre em outra aba)</span>
        </Link>
      )}
    </li>
  );
}
