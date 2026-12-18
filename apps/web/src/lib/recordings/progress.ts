import { progressPercent, resumePosition } from "@vippin/core/domain/recording-progress";
import type { Recording, RecordingProgress } from "@vippin/core/models/recording";

/**
 * Calls `progressPercent` safely so the UI keeps working if the backend
 * contract is still stubbed.
 */
export function safeProgressPercent(
  progress: RecordingProgress | undefined,
  fallbackDurationSeconds?: number
): number | null {
  if (!progress) return null;
  try {
    return progressPercent(
      progress.positionSeconds,
      progress.durationSeconds ?? fallbackDurationSeconds,
      progress.completed
    );
  } catch {
    return null;
  }
}

/**
 * Calls `resumePosition` safely so the player keeps working if the backend
 * contract is still stubbed.
 */
export function safeResumePosition(
  progress: RecordingProgress | undefined,
  fallbackDurationSeconds?: number
): number | null {
  if (!progress) return null;
  try {
    return resumePosition(
      progress.positionSeconds,
      progress.durationSeconds ?? fallbackDurationSeconds,
      progress.completed
    );
  } catch {
    return null;
  }
}

/**
 * Returns non-completed recordings ordered by the viewer's most recent
 * progress first, capped at `limit`.
 */
export function selectContinueWatching(
  recordings: readonly Recording[],
  progressList: readonly RecordingProgress[],
  limit = 10
): Recording[] {
  if (recordings.length === 0 || progressList.length === 0) return [];
  const byId = new Map(recordings.map((recording) => [recording.id, recording]));
  const result: Recording[] = [];
  for (const progress of progressList) {
    if (progress.completed) continue;
    const recording = byId.get(progress.recordingId);
    if (!recording) continue;
    result.push(recording);
    if (result.length >= limit) break;
  }
  return result;
}

/**
 * Server list merged with what this page already saved locally: per video, the
 * most recent entry wins, so a late server answer never brings back an older
 * position. Most recent first.
 */
export function mergeProgressLists(
  server: RecordingProgress[],
  local: RecordingProgress[]
): RecordingProgress[] {
  const byId = new Map<string, RecordingProgress>();
  for (const item of [...server, ...local]) {
    const known = byId.get(item.recordingId);
    if (!known || item.updatedAt.getTime() >= known.updatedAt.getTime()) {
      byId.set(item.recordingId, { ...item, completed: item.completed || Boolean(known?.completed) });
    } else if (item.completed && !known.completed) {
      byId.set(item.recordingId, { ...known, completed: true });
    }
  }
  return [...byId.values()].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
}
