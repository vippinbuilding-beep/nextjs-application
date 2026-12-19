"use client";

import { Check } from "lucide-react";

import type { MemberPlan } from "@vippin/core/models/member-area";
import { cn } from "@vippin/ui/lib/utils";

interface PlanAccessChipsProps {
  plans: MemberPlan[];
  restricted: boolean;
  selectedPlanIds: string[];
  onChange: (next: { restricted: boolean; planIds: string[] }) => void;
  allLabel?: string;
  disabled?: boolean;
  error?: string | null;
  containerRef?: React.RefObject<HTMLDivElement | null>;
}

/**
 * Monochrome toggle chips for plan-based access: "Todos" chip alongside each
 * selectable plan. Clicking a specific plan while "Todos" is active immediately
 * switches to restricted mode with that plan selected.
 */
export function PlanAccessChips({
  plans,
  restricted,
  selectedPlanIds,
  onChange,
  allLabel = "Todos os membros",
  disabled = false,
  error,
  containerRef,
}: PlanAccessChipsProps) {
  function selectAll() {
    onChange({ restricted: false, planIds: selectedPlanIds });
  }

  function togglePlan(planId: string) {
    if (!restricted) {
      onChange({ restricted: true, planIds: [planId] });
      return;
    }
    const exists = selectedPlanIds.includes(planId);
    const nextIds = exists
      ? selectedPlanIds.filter((id) => id !== planId)
      : [...selectedPlanIds, planId];
    onChange({ restricted: true, planIds: nextIds });
  }

  const chipBase =
    "interactive-press inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium outline-none transition-[color,background-color,border-color,transform] duration-200 ease-spring-soft focus-visible:ring-4 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50";

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      className="flex flex-col gap-2.5 outline-none"
    >
      <div role="group" aria-label="Planos com acesso" className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={disabled}
          aria-pressed={!restricted}
          onClick={selectAll}
          className={cn(
            chipBase,
            !restricted
              ? "border-transparent bg-secondary text-secondary-foreground"
              : "border-border bg-card text-foreground mouse:hover:bg-accent",
          )}
        >
          {!restricted && <Check className="size-3.5" aria-hidden />}
          <span>{allLabel}</span>
        </button>

        {plans.map((plan) => {
          const active = restricted && selectedPlanIds.includes(plan.id);
          return (
            <button
              key={plan.id}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => togglePlan(plan.id)}
              className={cn(
                chipBase,
                active
                  ? "border-transparent bg-secondary text-secondary-foreground"
                  : "border-border bg-card text-foreground mouse:hover:bg-accent",
                !plan.isActive && !active && "text-muted-foreground",
              )}
            >
              {active && <Check className="size-3.5" aria-hidden />}
              <span>
                {plan.name}
                {!plan.isActive && " (arquivado)"}
              </span>
            </button>
          );
        })}
      </div>

      {plans.length === 0 && (
        <p className="text-muted-foreground text-balance text-[13px]">
          Todos os membros terão acesso. Crie planos para escolher quem participa.
        </p>
      )}

      {error && (
        <p role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      )}
    </div>
  );
}
