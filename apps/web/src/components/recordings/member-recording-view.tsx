"use client";

import { ArrowLeft, Pencil, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { MemberVideoPlaylist } from "@/components/recordings/member-video-playlist";
import { RecordingComments } from "@/components/recordings/recording-comments";
import { getRecordingCoverUrl } from "@/components/recordings/recording-cover";
import { RecordingRating } from "@/components/recordings/recording-rating";
import { RecordingVideoPlayer } from "@/components/recordings/recording-video-player";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  formatRatingAverage,
  formatRecordingDuration,
  memberRecordingsListPath,
} from "@/lib/recordings/format";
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
  const { areaName, creatorId, creatorName, people, ensurePeople } = useCommunity();
  const [playlist, setPlaylist] = useState<Recording[] | null>(null);
  const [playlistError, setPlaylistError] = useState<string | null>(null);

  const isOwner = access === "owner";
  const duration = formatRecordingDuration(recording.durationSeconds);
  const poster = recording.coverPath
    ? getRecordingCoverUrl(recording.id, recording.coverPath)
    : null;
  const listHref = memberRecordingsListPath(creatorSlug);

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
                          className="size-4 fill-primary text-primary"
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
          loadError={playlistError}
        />
      </div>
    </div>
  );
}
