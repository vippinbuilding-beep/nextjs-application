import { Check, type LucideIcon } from "lucide-react";

import { cn } from "../lib/utils";

export type IconTileTone = "violet" | "pink" | "orange" | "green" | "muted";

const TONES: Record<IconTileTone, { tile: string; dot: string }> = {
  violet: {
    tile: "to-chart-1/15 shadow-chart-1/30 text-violet-600 dark:text-chart-1",
    dot: "bg-chart-1",
  },
  pink: {
    tile: "to-chart-2/15 shadow-chart-2/30 text-pink-600 dark:text-chart-2",
    dot: "bg-chart-2",
  },
  orange: {
    tile: "to-chart-3/20 shadow-chart-3/35 text-orange-600 dark:text-chart-3",
    dot: "bg-chart-3",
  },
  green: {
    tile: "to-success/15 shadow-success/30 text-success",
    dot: "bg-success",
  },
  muted: { tile: "", dot: "bg-muted-foreground" },
};

interface IconTileProps {
  icon: LucideIcon;
  tone: IconTileTone;
  size?: "sm" | "md";
  /** Mostra o selo de concluído no canto. */
  done?: boolean;
  className?: string;
}

/**
 * Ícone num bloco arredondado com a cor subindo da base e sombra no mesmo tom
 * (sem borda: borda ou sombra, nunca as duas). `muted` é o estado apagado.
 */
export function IconTile({ icon: Icon, tone, size = "md", done = false, className }: IconTileProps) {
  const muted = tone === "muted";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative flex shrink-0 items-center justify-center",
        size === "md" ? "size-13 rounded-2xl" : "size-9 rounded-xl",
        muted
          ? "bg-muted text-muted-foreground/60"
          : cn("bg-linear-to-b from-card from-40% shadow-md", TONES[tone].tile),
        className
      )}
    >
      <Icon className={size === "md" ? "size-6" : "size-[18px]"} strokeWidth={1.75} />
      {done && !muted && (
        <span
          className={cn(
            "absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border-2 border-card text-card",
            TONES[tone].dot
          )}
        >
          <Check className="size-3" strokeWidth={3} />
        </span>
      )}
    </span>
  );
}
