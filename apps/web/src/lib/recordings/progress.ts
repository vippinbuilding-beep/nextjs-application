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
 * Server list merged with what this page already saved locally. Local entries
 * always win (they were saved by this page after the request left), without
 * comparing timestamps: the browser clock and the database clock can differ
 * by minutes. "Watched to the end" never goes back to false. Local entries
 * first (in their order), then the rest of the server list, most recent first.
 */
export function mergeProgressLists(
  server: RecordingProgress[],
  local: RecordingProgress[]
): RecordingProgress[] {
  const serverById = new Map(server.map((item) => [item.recordingId, item]));
  const localIds = new Set(local.map((item) => item.recordingId));
  const merged = local.map((item) => ({
    ...item,
    completed: item.completed || Boolean(serverById.get(item.recordingId)?.completed),
  }));
  const rest = server
    .filter((item) => !localIds.has(item.recordingId))
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  return [...merged, ...rest];
}
