"use client";

import { Eye } from "lucide-react";

/** Floating pill while the creator sees the area as a member. */
export function MemberPreviewBar({ onExit }: { onExit: () => void }) {
  return (
    <div
      role="status"
      className="bg-secondary text-secondary-foreground shadow-elevated fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full py-1.5 pr-1.5 pl-4 text-sm font-medium"
    >
      <Eye className="size-4 shrink-0" aria-hidden />
      <span className="whitespace-nowrap">Vendo como membro</span>
      <button
        type="button"
        onClick={onExit}
        className="bg-background text-foreground focus-visible:ring-ring/30 min-h-9 rounded-full px-4 text-sm font-medium outline-none transition-opacity mouse:hover:opacity-90 focus-visible:ring-4"
      >
        Voltar a criador
      </button>
    </div>
  );
}
