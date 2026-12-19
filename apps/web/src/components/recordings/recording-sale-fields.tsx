"use client";

import { PayoutDetailsNotice } from "@/components/creator/payout-details-notice";
import { formatBRL, parseReaisToCents } from "@vippin/core/domain/money";
import { RECORDING_LIMITS } from "@vippin/core/domain/recording";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { cn } from "@vippin/ui/lib/utils";

interface RecordingSaleFieldsProps {
  hasPayoutDetails: boolean;
  forSale: boolean;
  onForSaleChange: (forSale: boolean) => void;
  priceText: string;
  onPriceTextChange: (priceText: string) => void;
  disabled?: boolean;
  priceError?: string | null;
  priceInputRef?: React.RefObject<HTMLInputElement | null>;
}

/**
 * Standalone sale controls for a recording.
 * Shows only the price (no fee breakdown); requires payout details (`pix_key`)
 * before enabling standalone sales.
 */
export function RecordingSaleFields({
  hasPayoutDetails,
  forSale,
  onForSaleChange,
  priceText,
  onPriceTextChange,
  disabled = false,
  priceError,
  priceInputRef,
}: RecordingSaleFieldsProps) {
  if (!hasPayoutDetails) {
    return <PayoutDetailsNotice action="vender vídeos avulsos" />;
  }

  const parsedCents = parseReaisToCents(priceText);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="recording-for-sale" className="text-[15px] font-medium">
            Vender para quem não é membro
          </Label>
          <p className="text-muted-foreground text-balance text-sm">
            Membros continuam assistindo de graça. Desligar a venda não tira o acesso de quem já
            comprou.
          </p>
        </div>

        <button
          id="recording-for-sale"
          type="button"
          role="switch"
          aria-checked={forSale}
          disabled={disabled}
          onClick={() => onForSaleChange(!forSale)}
          className={cn(
            "relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 outline-none focus-visible:ring-4 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50",
            forSale ? "bg-secondary" : "bg-muted-foreground/30",
          )}
        >
          <span
            className={cn(
              "ease-spring-soft pointer-events-none block size-5 rounded-full transition-transform duration-200",
              forSale
                ? "bg-secondary-foreground translate-x-6"
                : "bg-background translate-x-1",
            )}
          />
        </button>
      </div>

      {forSale && (
        <div className="animate-[pop_200ms_var(--spring-soft)_both] flex flex-col gap-2 sm:max-w-xs">
          <Label htmlFor="recording-price" className="text-sm font-medium">
            Preço (em reais)
          </Label>
          <div className="relative">
            <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 z-10 -translate-y-1/2 text-sm font-semibold">
              R$
            </span>
            <Input
              ref={priceInputRef}
              id="recording-price"
              inputMode="decimal"
              value={priceText}
              onChange={(e) => onPriceTextChange(e.target.value)}
              placeholder="49,90"
              aria-invalid={Boolean(priceError) || undefined}
              className="h-11 pl-10 text-base md:text-[15px]"
              disabled={disabled}
            />
          </div>
          {priceError ? (
            <p role="alert" className="text-destructive text-[13px] font-medium">
              {priceError}
            </p>
          ) : (
            <p className="text-muted-foreground text-[13px] tabular-nums">
              Entre {formatBRL(RECORDING_LIMITS.minPriceCents)} e{" "}
              {formatBRL(RECORDING_LIMITS.maxPriceCents)}.
              {parsedCents > 0 ? ` Valor: ${formatBRL(parsedCents)}.` : ""}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
