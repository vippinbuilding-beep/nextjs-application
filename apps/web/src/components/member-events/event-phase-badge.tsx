import type { MemberEventPhase } from "@vippin/core/models/member-event";
import { cn } from "@vippin/ui/lib/utils";

interface EventPhaseBadgeProps {
  phase: MemberEventPhase;
  className?: string;
}

/**
 * Selo do momento do evento. "Ao vivo" tem o único loop permitido (ponto
 * pequeno pulsando, desligado com movimento reduzido pelo `globals.css`).
 */
export function EventPhaseBadge({ phase, className }: EventPhaseBadgeProps) {
  if (phase === "live") {
    return (
      <span
        className={cn(
          "bg-destructive/12 text-destructive inline-flex w-fit items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold",
          className
        )}
      >
        <span className="relative flex size-2" aria-hidden>
          <span className="bg-destructive absolute inline-flex size-full animate-ping rounded-full opacity-60" />
          <span className="bg-destructive relative inline-flex size-2 rounded-full" />
        </span>
        Ao vivo
      </span>
    );
  }
  if (phase === "open") {
    return (
      <span
        className={cn(
          "bg-success/15 text-success inline-flex w-fit items-center rounded-full px-3 py-1 text-sm font-semibold",
          className
        )}
      >
        Sala aberta
      </span>
    );
  }
  if (phase === "cancelled") {
    return (
      <span
        className={cn(
          "bg-muted text-muted-foreground inline-flex w-fit items-center rounded-full px-3 py-1 text-sm font-medium",
          className
        )}
      >
        Cancelado
      </span>
    );
  }
  return null;
}
