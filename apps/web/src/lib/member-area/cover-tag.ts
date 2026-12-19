/**
 * Streaming-style tags on covers (pedido do dono, 19/12/2026): "Em breve" on
 * events that have not happened yet and "Recente" on the last video and the
 * last event that came in. Red only for "Ao vivo".
 */
export type CoverTag = "live" | "soon" | "recent";

export const COVER_TAG_LABEL: Record<CoverTag, string> = {
  live: "Ao vivo",
  soon: "Em breve",
  recent: "Recente",
};

/** Id of the newest item, or null for an empty list. */
export function newestId<T extends { id: string }>(items: readonly T[], date: (item: T) => Date): string | null {
  let best: T | null = null;
  for (const item of items) {
    const time = date(item).getTime();
    if (Number.isNaN(time)) continue;
    if (!best || time > date(best).getTime()) best = item;
  }
  return best?.id ?? null;
}

export function eventCoverTag(
  phase: "upcoming" | "open" | "live" | "ended" | "cancelled",
  isNewest: boolean,
): CoverTag | null {
  if (phase === "live") return "live";
  if (phase === "cancelled") return null;
  if (isNewest) return "recent";
  if (phase === "upcoming" || phase === "open") return "soon";
  return null;
}

export function videoCoverTag(isNewest: boolean): CoverTag | null {
  return isNewest ? "recent" : null;
}
