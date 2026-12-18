"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  PROGRESS_COMPLETED_RATIO,
  progressPercent,
  resumePosition,
} from "@vippin/core/domain/recording-progress";
import type { Recording, RecordingProgress } from "@vippin/core/models/recording";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";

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
 * Loads the logged-in viewer's video progress for a member area once per
 * `areaId` and exposes it as a list (most recent first) and a lookup map.
 * Errors (including unimplemented stubs) are ignored so the screen never breaks.
 */
export function useRecordingProgress(areaId: string) {
  const [progressList, setProgressList] = useState<RecordingProgress[]>([]);

  useEffect(() => {
    let cancelled = false;
    setProgressList([]);

    recordingRepository
      .listMyProgress(areaId)
      .then((list) => {
        if (!cancelled) setProgressList(list);
      })
      .catch(() => {
        if (!cancelled) setProgressList([]);
      });

    return () => {
      cancelled = true;
    };
  }, [areaId]);

  const progressById = useMemo(() => {
    const map = new Map<string, RecordingProgress>();
    for (const item of progressList) {
      map.set(item.recordingId, item);
    }
    return map;
  }, [progressList]);

  const upsertLocalProgress = useCallback(
    (recordingId: string, positionSeconds: number, durationSeconds: number) => {
      setProgressList((current) => {
        const existing = current.find((item) => item.recordingId === recordingId);
        const clamped =
          durationSeconds > 0
            ? Math.min(Math.max(0, positionSeconds), durationSeconds)
            : Math.max(0, positionSeconds);
        const reachedEnd =
          durationSeconds > 0 && clamped / durationSeconds >= PROGRESS_COMPLETED_RATIO;
        const nextItem: RecordingProgress = {
          recordingId,
          positionSeconds: clamped,
          durationSeconds: durationSeconds > 0 ? durationSeconds : existing?.durationSeconds,
          completed: Boolean(existing?.completed || reachedEnd),
          updatedAt: new Date(),
        };
        const rest = current.filter((item) => item.recordingId !== recordingId);
        return [nextItem, ...rest];
      });
    },
    []
  );

  return { progressList, progressById, upsertLocalProgress };
}
