"use client";

import { Check } from "lucide-react";

import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";

export type SaveButtonStatus = "idle" | "saving" | "saved";

interface SaveButtonProps {
  status: SaveButtonStatus;
  idleLabel: string;
  savingLabel?: string;
  savedLabel?: string;
  size?: "default" | "lg" | "sm";
  disabled?: boolean;
  className?: string;
}

/**
 * Primary yellow submit button with "Salvando..." while busy and a brief
 * checkmark pop on completion.
 */
export function SaveButton({
  status,
  idleLabel,
  savingLabel = "Salvando...",
  savedLabel = "Salvo",
  size = "default",
  disabled = false,
  className,
}: SaveButtonProps) {
  const busy = status !== "idle";

  return (
    <Button
      type="submit"
      size={size}
      disabled={disabled || busy}
      aria-busy={status === "saving"}
      className={cn(status === "saved" && "disabled:opacity-100", className)}
    >
      {status === "saving" ? (
        <span>{savingLabel}</span>
      ) : status === "saved" ? (
        <span className="animate-[pop_220ms_var(--spring-soft)_both] inline-flex items-center gap-1.5">
          <Check className="size-4 stroke-[2.5]" aria-hidden />
          <span>{savedLabel}</span>
        </span>
      ) : (
        <span>{idleLabel}</span>
      )}
    </Button>
  );
}
