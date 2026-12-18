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
  positionSeconds: number,
  durationSeconds: number | undefined,
  completed: boolean
): number | null {
  if (completed) return 100;
  if (!durationSeconds || durationSeconds <= 0 || !Number.isFinite(durationSeconds)) return null;
  return Math.min(100, Math.max(0, Math.round((positionSeconds / durationSeconds) * 100)));
}

/** Where to resume: null when completed, too early, or in the last 10 seconds. */
export function resumePosition(
  positionSeconds: number,
  durationSeconds: number | undefined,
  completed: boolean
): number | null {
  if (completed || !Number.isFinite(positionSeconds) || positionSeconds < PROGRESS_MIN_SECONDS) return null;
  if (durationSeconds !== undefined && durationSeconds - positionSeconds <= 10) return null;
  return positionSeconds;
}
