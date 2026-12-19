"use client";

import { ArrowLeft, Pencil, Star } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { MemberVideoPlaylist } from "@/components/recordings/member-video-playlist";
import { RecordingComments } from "@/components/recordings/recording-comments";
import { getRecordingCoverUrl } from "@/components/recordings/recording-cover";
import { RecordingRating } from "@/components/recordings/recording-rating";
import { RecordingVideoPlayer } from "@/components/recordings/recording-video-player";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useRecordingProgress } from "@/hooks/use-recording-progress";
import { safeResumePosition } from "@/lib/recordings/progress";
import {
  formatRatingAverage,
  formatRecordingDuration,
  memberRecordingsListPath,
} from "@/lib/recordings/format";
import {
  PROGRESS_MIN_SECONDS,
  PROGRESS_SAVE_INTERVAL_MS,
} from "@vippin/core/domain/recording-progress";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import type { Recording, RecordingAccess } from "@vippin/core/models/recording";
import { Button } from "@vippin/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@vippin/ui/tabs";

interface MemberRecordingViewProps {
  recording: Recording;
  access: RecordingAccess;
  creatorSlug: string;
  /** Optional slot for rating + comments. */
  engagementSlot?: React.ReactNode;
}

/**
 * Member area focus watch page: custom top bar, player + metadata + underline tabs
 * on the left, and scrollable area playlist on the right (stacks below on mobile).
 */
export function MemberRecordingView({
  recording,
  access,
  creatorSlug,
  engagementSlot,
}: MemberRecordingViewProps) {
  const { areaName, creatorId, creatorName, people, ensurePeople, setPresenceActivity } =
    useCommunity();
  const { progressById, upsertLocalProgress } = useRecordingProgress(recording.areaId);
  const [playlist, setPlaylist] = useState<Recording[] | null>(null);
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const latestPlaybackRef = useRef<{ position: number; duration: number }>({
    position: 0,
    duration: 0,
  });
  const lastSavedAtRef = useRef(0);
  const lastSavedPositionRef = useRef(-1);

  const isOwner = access === "owner";
  const duration = formatRecordingDuration(recording.durationSeconds);
  const poster = recording.coverPath
    ? getRecordingCoverUrl(recording.id, recording.coverPath)
    : null;
  const listHref = memberRecordingsListPath(creatorSlug);
  const initialResumeSeconds = useMemo(
    () => safeResumePosition(progressById.get(recording.id), recording.durationSeconds),
    [progressById, recording.id, recording.durationSeconds]
  );

  useEffect(() => {
    latestPlaybackRef.current = { position: 0, duration: 0 };
    lastSavedAtRef.current = 0;
    lastSavedPositionRef.current = -1;
  }, [recording.id]);

  const persistProgress = useCallback(
    (positionSeconds: number, durationSeconds: number, force = false) => {
      if (!Number.isFinite(positionSeconds) || !Number.isFinite(durationSeconds)) return;
      if (durationSeconds <= 0 || positionSeconds < PROGRESS_MIN_SECONDS) return;
      const roundedPosition = Math.floor(positionSeconds);
      if (!force && roundedPosition === lastSavedPositionRef.current) return;

      lastSavedAtRef.current = Date.now();
      lastSavedPositionRef.current = roundedPosition;
      upsertLocalProgress(recording.id, positionSeconds, durationSeconds);
      void recordingRepository
        .saveProgress(recording.id, positionSeconds, durationSeconds)
        .catch(() => {});
    },
    [recording.id, upsertLocalProgress]
  );

  const handlePlaybackTimeUpdate = useCallback(
    (currentTime: number, mediaDuration: number, playing: boolean) => {
      latestPlaybackRef.current = { position: currentTime, duration: mediaDuration };
      if (!playing) return;
      if (Date.now() - lastSavedAtRef.current < PROGRESS_SAVE_INTERVAL_MS) return;
      persistProgress(currentTime, mediaDuration);
    },
    [persistProgress]
  );

  const handlePlaybackPause = useCallback(
    (currentTime: number, mediaDuration: number) => {
      latestPlaybackRef.current = { position: currentTime, duration: mediaDuration };
      persistProgress(currentTime, mediaDuration);
    },
    [persistProgress]
  );

  const handlePlaybackEnded = useCallback(
    (mediaDuration: number) => {
      latestPlaybackRef.current = { position: mediaDuration, duration: mediaDuration };
      persistProgress(mediaDuration, mediaDuration, true);
    },
    [persistProgress]
  );

  useEffect(() => {
    const flush = () => {
      const { position, duration: mediaDuration } = latestPlaybackRef.current;
      persistProgress(position, mediaDuration);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [persistProgress]);

  useEffect(() => {
    setPresenceActivity({ kind: "video", videoId: recording.id });
    return () => setPresenceActivity(undefined);
  }, [recording.id, setPresenceActivity]);

  useEffect(() => {
    ensurePeople([creatorId]);
  }, [creatorId, ensurePeople]);

  useEffect(() => {
    let cancelled = false;
    recordingRepository
      .listPublishedByArea(recording.areaId)
      .then((list) => {
        if (!cancelled) {
          setPlaylist(list);
          setPlaylistError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPlaylistError(
            err instanceof Error
              ? err.message
              : "Não foi possível carregar os outros vídeos."
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [recording.areaId]);

  const creatorPerson = people.get(creatorId);

  const positionLabel = useMemo(() => {
    if (!playlist || playlist.length === 0) return null;
    const index = playlist.findIndex((item) => item.id === recording.id);
    if (index === -1) return null;
    return `Vídeo ${index + 1} de ${playlist.length}`;
  }, [playlist, recording.id]);

  return (
    <div className="flex min-h-screen w-full flex-col bg-background text-foreground lg:h-dvh lg:overflow-hidden">
      <header className="flex min-h-16 shrink-0 items-center justify-between gap-4 border-b border-border bg-background px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <Link
            href={listHref}
            className="interactive-press inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/30"
          >
            <ArrowLeft className="size-4" aria-hidden />
            <span>Voltar pro início</span>
          </Link>

          <nav
            aria-label="Localização"
            className="hidden min-w-0 items-center gap-2 text-sm text-muted-foreground sm:flex"
          >
            <Link
              href={listHref}
              className="shrink-0 transition-colors hover:text-foreground focus-visible:rounded focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/30"
            >
              {areaName}
            </Link>
            <span aria-hidden className="text-muted-foreground/50">
              /
            </span>
            <span className="truncate text-foreground/90">{recording.title}</span>
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {positionLabel && (
            <span className="hidden text-sm text-muted-foreground tabular-nums md:inline">
              {positionLabel}
            </span>
          )}

          {isOwner && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/painel/membros/videos/${recording.id}`}>
                <Pencil className="size-4" />
                Editar
              </Link>
            </Button>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <main className="min-h-0 flex-1 lg:overflow-y-auto">
          <article className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-8 sm:py-7">
            <RecordingVideoPlayer
              recordingId={recording.id}
              poster={poster}
              initialTime={initialResumeSeconds}
              onPlaybackTimeUpdate={handlePlaybackTimeUpdate}
              onPlaybackPause={handlePlaybackPause}
              onPlaybackEnded={handlePlaybackEnded}
              className="rounded-3xl"
            />

            <div className="flex flex-col gap-3">
              <h1 className="text-2xl font-semibold tracking-[-0.025em] break-words sm:text-3xl lg:text-4xl">
                {recording.title}
              </h1>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-2.5">
                  <UserAvatar
                    userId={creatorId}
                    name={creatorName}
                    avatarPath={creatorPerson?.avatarPath}
                    avatarUrl={creatorPerson?.avatarUrl}
                    size="sm"
                  />
                  <span>
                    com <span className="font-medium text-foreground">{creatorName}</span>
                  </span>
                </span>
                {duration && <span>{duration}</span>}
              </div>
            </div>

            {engagementSlot ?? (
              <Tabs defaultValue="sobre" className="gap-6 pt-1">
                <TabsList variant="underline">
                  <TabsTrigger value="sobre">Sobre</TabsTrigger>
                  <TabsTrigger value="comentarios">
                    Comentários ({recording.commentCount})
                  </TabsTrigger>
                  <TabsTrigger value="avaliacao">Avaliação</TabsTrigger>
                </TabsList>

                <TabsContent value="sobre">
                  {recording.description ? (
                    <p className="max-w-[65ch] text-base leading-relaxed whitespace-pre-line break-words text-foreground/90">
                      {recording.description}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Este vídeo não tem descrição.
                    </p>
                  )}
                </TabsContent>

                <TabsContent value="comentarios">
                  <RecordingComments recordingId={recording.id} isOwner={isOwner} />
                </TabsContent>

                <TabsContent value="avaliacao">
                  {isOwner ? (
                    recording.ratingAverage != null && recording.ratingCount > 0 ? (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Star
                          className="size-4 fill-foreground text-foreground"
                          aria-hidden
                        />
                        <span className="font-semibold text-foreground tabular-nums">
                          {formatRatingAverage(recording.ratingAverage)}
                        </span>
                        <span className="tabular-nums">
                          ({recording.ratingCount}{" "}
                          {recording.ratingCount === 1 ? "avaliação" : "avaliações"})
                        </span>
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Nenhuma avaliação ainda.
                      </p>
                    )
                  ) : (
                    <RecordingRating
                      recordingId={recording.id}
                      isOwner={isOwner}
                      initialSummary={
                        recording.ratingAverage != null
                          ? {
                              average: recording.ratingAverage,
                              count: recording.ratingCount,
                            }
                          : undefined
                      }
                    />
                  )}
                </TabsContent>
              </Tabs>
            )}
          </article>
        </main>

        <MemberVideoPlaylist
          areaName={areaName}
          creatorSlug={creatorSlug}
          currentRecordingId={recording.id}
          recordings={playlist}
          progressById={progressById}
          loadError={playlistError}
        />
      </div>
    </div>
  );
}
