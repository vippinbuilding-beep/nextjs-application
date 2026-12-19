import { Lock } from "lucide-react";

import { cn } from "@vippin/ui/lib/utils";

const PLAN_LIST = new Intl.ListFormat("pt-BR", { style: "long", type: "conjunction" });

/** "Só no plano Ouro" / "Só no plano Prata e Ouro". Nada quando é aberto a todos. */
export function PlanRestriction({ planNames, className }: { planNames: string[]; className?: string }) {
  if (planNames.length === 0) return null;
  return (
    <p className={cn("text-muted-foreground flex items-center gap-1.5 text-sm", className)}>
      <Lock className="size-3.5 shrink-0" aria-hidden />
      <span>Só no plano {PLAN_LIST.format(planNames)}</span>
    </p>
  );
}
