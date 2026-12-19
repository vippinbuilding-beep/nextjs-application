import type { BuildHomeShowcase } from "@/lib/member-area/home-showcase-contract";

/** Stub: Codex replaces it with the real selector (see the contract). */
export const buildHomeShowcase: BuildHomeShowcase = ({ recordings }) => ({
  hero: recordings.slice(0, 1).map((recording) => ({ kind: "video", recording, progressPercent: null })),
  shelves: recordings.length
    ? [{ id: "recent", title: "Vídeos recentes", items: recordings.map((recording) => ({ recording, progressPercent: null, isNew: false })) }]
    : [],
});
