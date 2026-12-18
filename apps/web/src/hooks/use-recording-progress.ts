"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { PROGRESS_COMPLETED_RATIO } from "@vippin/core/domain/recording-progress";
import type { RecordingProgress } from "@vippin/core/models/recording";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";

import { mergeProgressLists } from "@/lib/recordings/progress";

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
        // Keep what this page saved while the request was on its way.
        if (!cancelled) setProgressList((current) => mergeProgressLists(list, current));
      })
      // A failed load keeps what this page already saved (the list was reset
      // when the area changed).
      .catch(() => {});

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
