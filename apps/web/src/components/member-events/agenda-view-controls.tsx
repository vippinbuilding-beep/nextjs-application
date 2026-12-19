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

const CREATE_BUTTON_CLASS =
  "interactive-press inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-colors duration-200 mouse:hover:bg-primary/90 focus-visible:ring-4 focus-visible:ring-ring/30";

/**
 * Right-side toolbar controls for the agenda: segmented List | Calendar view
 * switcher and the owner's primary "+" button to create an event (all 40px).
 */
export function AgendaViewControls({
  view,
  onViewChange,
  isOwner,
  onCreateEvent,
}: AgendaViewControlsProps) {
  return (
    <div className="flex items-center gap-2">
      <div
        role="group"
        aria-label="Alternar visualização da agenda"
        className="inline-flex h-10 items-center rounded-full border border-border bg-card p-1"
      >
        <button
          type="button"
          onClick={() => onViewChange("list")}
          aria-label="Visualização em lista"
          aria-pressed={view === "list"}
          className={cn(
            "interactive-press inline-flex size-8 cursor-pointer items-center justify-center rounded-full outline-none transition-colors duration-200 focus-visible:ring-4 focus-visible:ring-ring/30",
            view === "list"
              ? "bg-secondary text-secondary-foreground"
              : "text-muted-foreground mouse:hover:text-foreground",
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
            "interactive-press inline-flex size-8 cursor-pointer items-center justify-center rounded-full outline-none transition-colors duration-200 focus-visible:ring-4 focus-visible:ring-ring/30",
            view === "calendar"
              ? "bg-secondary text-secondary-foreground"
              : "text-muted-foreground mouse:hover:text-foreground",
          )}
        >
          <CalendarDays className="size-4" aria-hidden />
        </button>
      </div>

      {isOwner &&
        (onCreateEvent ? (
          <button
            type="button"
            onClick={onCreateEvent}
            aria-label="Novo evento"
            title="Novo evento"
            className={CREATE_BUTTON_CLASS}
          >
            <Plus className="size-4" aria-hidden />
          </button>
        ) : (
          <Link
            href="/painel/membros/eventos/novo"
            aria-label="Novo evento"
            title="Novo evento"
            className={CREATE_BUTTON_CLASS}
          >
            <Plus className="size-4" aria-hidden />
          </Link>
        ))}
    </div>
  );
}
