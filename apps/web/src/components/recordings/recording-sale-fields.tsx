"use client";

import { PayoutDetailsNotice } from "@/components/creator/payout-details-notice";
import { RECORDING_LIMITS } from "@vippin/core/domain/recording";
import { formatBRL, parseReaisToCents } from "@vippin/core/domain/money";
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
}: RecordingSaleFieldsProps) {
  if (!hasPayoutDetails) {
    return <PayoutDetailsNotice action="vender gravações avulsas" />;
  }

  const parsedCents = parseReaisToCents(priceText);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="recording-for-sale" className="text-base font-medium">
            Vender para quem não é membro
          </Label>
          <p className="text-muted-foreground text-sm">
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
            "relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
            forSale ? "bg-primary" : "bg-muted"
          )}
        >
          <span
            className={cn(
              "pointer-events-none block size-5 rounded-full bg-background shadow-sm transition-transform",
              forSale ? "translate-x-6" : "translate-x-1"
            )}
          />
        </button>
      </div>

      {forSale && (
        <div className="flex flex-col gap-2 sm:max-w-xs">
          <Label htmlFor="recording-price">Preço (em reais)</Label>
          <div className="relative">
            <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 z-10 -translate-y-1/2 text-sm font-semibold">
              R$
            </span>
            <Input
              id="recording-price"
              inputMode="decimal"
              value={priceText}
              onChange={(e) => onPriceTextChange(e.target.value)}
              placeholder="49,90"
              className="pl-10"
              disabled={disabled}
            />
          </div>
          <p className="text-muted-foreground text-xs">
            Entre {formatBRL(RECORDING_LIMITS.minPriceCents)} e{" "}
            {formatBRL(RECORDING_LIMITS.maxPriceCents)}.
            {parsedCents > 0 ? ` Valor: ${formatBRL(parsedCents)}.` : ""}
          </p>
        </div>
      )}
    </div>
  );
}
