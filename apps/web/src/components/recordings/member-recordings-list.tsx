"use client";

import { Film, Plus, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { RecordingCover } from "@/components/recordings/recording-cover";
import {
  formatRatingAverage,
  formatRecordingDuration,
  memberRecordingPath,
} from "@/lib/recordings/format";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import type { Recording } from "@vippin/core/models/recording";
import { Button } from "@vippin/ui/button";
import { Loading } from "@vippin/ui/loading";

/**
 * Member area "Gravações" tab: open grid of published recordings (most recent first).
 * Follows Espectro 2: large-radius cover, title, duration and star rating below, no card box.
 */
export function MemberRecordingsList() {
  const { areaId, areaName, creatorSlug, isOwner } = useCommunity();
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    recordingRepository
      .listPublishedByArea(areaId)
      .then((list) => {
        if (!cancelled) setRecordings(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Não foi possível carregar as gravações."
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [areaId]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-12 px-5 py-8 sm:px-8 sm:py-10">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl font-semibold tracking-[-0.025em] sm:text-4xl">Gravações</h1>
            <p className="text-muted-foreground text-base sm:text-lg">
              Aulas e encontros gravados de {areaName}.
            </p>
          </div>
          {isOwner && (
            <Button asChild className="shrink-0">
              <Link href="/painel/membros/gravacoes/novo">
                <Plus className="size-4" />
                Nova gravação
              </Link>
            </Button>
          )}
        </header>

        {loadError ? (
          <p className="text-destructive" role="alert">
            {loadError}
          </p>
        ) : recordings === null ? (
          <Loading className="text-muted-foreground size-6" />
        ) : recordings.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <span className="bg-secondary text-secondary-foreground flex size-12 items-center justify-center rounded-2xl">
              <Film className="size-5" aria-hidden />
            </span>
            <p className="text-muted-foreground text-lg">
              {isOwner
                ? "Nenhuma gravação publicada ainda. Suba a primeira no painel."
                : "Nenhuma gravação publicada por enquanto. Você recebe um aviso quando sair a próxima."}
            </p>
          </div>
        ) : (
          <ul className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {recordings.map((recording) => {
              const duration = formatRecordingDuration(recording.durationSeconds);
              return (
                <li key={recording.id}>
                  <Link
                    href={memberRecordingPath(creatorSlug, recording.slug)}
                    className="group flex flex-col gap-3 rounded-2xl outline-none focus-visible:ring-4 focus-visible:ring-ring/30"
                  >
                    <RecordingCover
                      recordingId={recording.id}
                      coverPath={recording.coverPath}
                      className="interactive-lift rounded-2xl"
                      sizes="(min-width: 1024px) 320px, (min-width: 640px) 50vw, 100vw"
                    />
                    <div className="flex flex-col gap-1.5 px-0.5">
                      <h2 className="line-clamp-2 text-lg font-semibold leading-snug break-words">
                        {recording.title}
                      </h2>
                      <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                        {duration && <span>{duration}</span>}
                        {recording.ratingAverage != null && recording.ratingCount > 0 && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Star className="fill-primary text-primary size-3.5" aria-hidden />
                            <span className="text-foreground font-medium">
                              {formatRatingAverage(recording.ratingAverage)}
                            </span>
                            <span>({recording.ratingCount})</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
