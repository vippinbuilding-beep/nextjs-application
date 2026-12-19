/**
 * Contract for the member area "Início" showcase (streaming style).
 * Codex implements `buildHomeShowcase` in `home-showcase.ts` (pure, unit tested)
 * and exposes `upcomingEvents` in the CommunityContext. agy builds the UI that
 * renders a `HomeShowcase` (hero carousel + horizontal shelves).
 */
import type { MemberEvent } from "@vippin/core/models/member-event";
import type { Recording, RecordingProgress } from "@vippin/core/models/recording";

/**
 * One slide of the hero at the top (Apple TV style). Order: an event that is
 * live now, then the newest videos; with no video, the next event.
 */
export type HomeHeroSlide =
  | { kind: "event"; event: MemberEvent; live: boolean }
  | { kind: "video"; recording: Recording; progressPercent: number | null };

/** A video card in a shelf. `progressPercent` is 0–100 or null when never opened. */
export interface HomeVideoItem {
  recording: Recording;
  progressPercent: number | null;
  /** Published in the last 7 days. */
  isNew: boolean;
}

export type HomeShelf =
  | { id: "events"; title: "Próximos encontros"; items: { event: MemberEvent; live: boolean }[] }
  | { id: "recent"; title: "Últimos encontros"; items: HomeVideoItem[] }
  | { id: "continue"; title: "Continue assistindo"; items: HomeVideoItem[] }
  | { id: "top-rated"; title: "Mais bem avaliados"; items: HomeVideoItem[] };

export interface HomeShowcase {
  /** At most 5 slides; empty when there is no event and no video. */
  hero: HomeHeroSlide[];
  /** Only shelves with at least one item, in the order above. Max 12 items each. */
  shelves: HomeShelf[];
}

export interface HomeShowcaseInput {
  /** Published videos of the area, newest first. */
  recordings: readonly Recording[];
  progressList: readonly RecordingProgress[];
  /** Events of the area (any phase); ended and cancelled ones are dropped. */
  events: readonly MemberEvent[];
  now: Date;
}

export type BuildHomeShowcase = (input: HomeShowcaseInput) => HomeShowcase;
