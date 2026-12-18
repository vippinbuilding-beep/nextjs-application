/**
 * Rules of "Continuar assistindo" (video progress in the member area).
 * Contract of the member area backend (18/12); implemented by Codex with tests.
 */

/** How often the player saves the position while playing (also on pause/end/leave). */
export const PROGRESS_SAVE_INTERVAL_MS = 10_000;

/** Watched this share of the video = completed. */
export const PROGRESS_COMPLETED_RATIO = 0.9;

/** Below this, nothing is saved (just opened the video). */
export const PROGRESS_MIN_SECONDS = 5;

/** 0–100, rounded; 100 when completed; null without a known duration. */
export function progressPercent(
  _positionSeconds: number,
  _durationSeconds: number | undefined,
  _completed: boolean
): number | null {
  throw new Error("progressPercent: not implemented yet (Codex).");
}

/** Where to resume: null when completed, too early, or in the last 10 seconds. */
export function resumePosition(
  _positionSeconds: number,
  _durationSeconds: number | undefined,
  _completed: boolean
): number | null {
  throw new Error("resumePosition: not implemented yet (Codex).");
}
