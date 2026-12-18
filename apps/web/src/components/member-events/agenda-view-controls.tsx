"use client";

import { CalendarDays, List, Plus } from "lucide-react";
import Link from "next/link";

import { cn } from "@vippin/ui/lib/utils";

export type AgendaViewMode = "calendar" | "list";

interface AgendaViewControlsProps {
  view: AgendaViewMode;
  onViewChange: (view: AgendaViewMode) => void;
  isOwner: boolean;
  /** When provided, the owner "+" button opens an inline dialog instead of navigating to the panel. */
  onCreateEvent?: () => void;
}

/**
 * Right-side toolbar controls for the agenda: owner "+" shortcut to create an
 * event and the segmented List | Calendar view switcher.
 */
export function AgendaViewControls({
  view,
  onViewChange,
  isOwner,
  onCreateEvent,
}: AgendaViewControlsProps) {
  return (
    <div className="flex items-center gap-2">
      {isOwner &&
        (onCreateEvent ? (
          <button
            type="button"
            onClick={onCreateEvent}
            aria-label="Novo evento"
            title="Novo evento"
            className="interactive-press inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-border bg-background/60 text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
          >
            <Plus className="size-4" aria-hidden />
          </button>
        ) : (
          <Link
            href="/painel/membros/eventos/novo"
            aria-label="Novo evento"
            title="Novo evento"
            className="interactive-press inline-flex size-9 items-center justify-center rounded-full border border-border bg-background/60 text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring/30"
          >
            <Plus className="size-4" aria-hidden />
          </Link>
        ))}

      <div
        role="group"
        aria-label="Alternar visualização da agenda"
        className="inline-flex items-center rounded-xl border border-border bg-background/60 p-0.5"
      >
        <button
          type="button"
          onClick={() => onViewChange("list")}
          aria-label="Visualização em lista"
          aria-pressed={view === "list"}
          className={cn(
            "interactive-press inline-flex size-8 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
            view === "list"
              ? "bg-secondary text-secondary-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          <List className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => onViewChange("calendar")}
          aria-label="Visualização em calendário"
          aria-pressed={view === "calendar"}
          className={cn(
            "interactive-press inline-flex size-8 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
            view === "calendar"
              ? "bg-secondary text-secondary-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          <CalendarDays className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
