/**
 * Contract for the member area "Início" showcase (streaming style).
 * Codex implements `buildHomeShowcase` in `home-showcase.ts` (pure, unit tested)
 * and exposes `upcomingEvents` in the CommunityContext. agy builds the UI that
 * renders a `HomeShowcase` (hero carousel + horizontal shelves).
 */
import type { MemberEvent } from "@vippin/core/models/member-event";
import type { Recording, RecordingProgress } from "@vippin/core/models/recording";

/** One slide of the hero at the top. Order: live now, next event, newest videos. */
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
  | { id: "continue"; title: "Continue assistindo"; items: HomeVideoItem[] }
  | { id: "events"; title: "Próximas lives"; items: { event: MemberEvent; live: boolean }[] }
  | { id: "recent"; title: "Vídeos recentes"; items: HomeVideoItem[] }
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
