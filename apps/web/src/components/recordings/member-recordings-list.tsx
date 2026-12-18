"use client";

import { Film, Play, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { MemberVideoArt } from "@/components/recordings/member-video-art";
import {
  isRecentRecording,
  MemberVideoCard,
} from "@/components/recordings/member-video-card";
import { useRecordingProgress } from "@/hooks/use-recording-progress";
import { selectContinueWatching } from "@/lib/recordings/progress";
import {
  formatRecordingDuration,
  memberRecordingPath,
} from "@/lib/recordings/format";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import type { Recording } from "@vippin/core/models/recording";
import { Button } from "@vippin/ui/button";

const ROW_LIMIT = 10;
const MIN_TOP_RATED_COUNT = 3;

/**
 * Member area "Início" (/videos): featured hero banner with hover preview,
 * horizontal rows ("Vídeos novos" and "Mais bem avaliados"), and full video grid.
 */
export function MemberRecordingsList() {
  const { areaId, areaName, creatorSlug, isOwner } = useCommunity();
  const { progressList, progressById } = useRecordingProgress(areaId);
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [featuredId, setFeaturedId] = useState<string | null>(null);
  const [previousFeaturedId, setPreviousFeaturedId] = useState<string | null>(null);
  const [hasSwitchedFeatured, setHasSwitchedFeatured] = useState(false);
  const [nowMs] = useState(() => Date.now());
  const allVideosRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    recordingRepository
      .listPublishedByArea(areaId)
      .then((list) => {
        if (!cancelled) {
          setRecordings(list);
          setFeaturedId(null);
          setPreviousFeaturedId(null);
          setHasSwitchedFeatured(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Não foi possível carregar os vídeos."
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [areaId]);

  const featured = useMemo(() => {
    if (!recordings || recordings.length === 0) return null;
    if (!featuredId) return recordings[0] ?? null;
    return recordings.find((item) => item.id === featuredId) ?? recordings[0] ?? null;
  }, [recordings, featuredId]);

  const previousFeatured = useMemo(() => {
    if (!recordings || !previousFeaturedId) return null;
    return recordings.find((item) => item.id === previousFeaturedId) ?? null;
  }, [recordings, previousFeaturedId]);

  const continueWatchingVideos = useMemo(
    () => (recordings ? selectContinueWatching(recordings, progressList, ROW_LIMIT) : []),
    [recordings, progressList]
  );

  const newVideos = useMemo(
    () => (recordings ? recordings.slice(0, ROW_LIMIT) : []),
    [recordings]
  );

  const topRatedVideos = useMemo(() => {
    if (!recordings) return [];
    const rated = recordings.filter(
      (item) => item.ratingAverage != null && item.ratingCount > 0
    );
    if (rated.length < MIN_TOP_RATED_COUNT) return [];
    return [...rated]
      .sort((a, b) => {
        const diff = (b.ratingAverage ?? 0) - (a.ratingAverage ?? 0);
        if (diff !== 0) return diff;
        return b.ratingCount - a.ratingCount;
      })
      .slice(0, ROW_LIMIT);
  }, [recordings]);

  const handlePreview = useCallback(
    (nextId: string) => {
      const currentId = featured?.id ?? null;
      if (!currentId || currentId === nextId) return;
      setPreviousFeaturedId(currentId);
      setFeaturedId(nextId);
      setHasSwitchedFeatured(true);
    },
    [featured?.id]
  );

  const scrollToAllVideos = useCallback(() => {
    allVideosRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const featuredDuration = featured
    ? formatRecordingDuration(featured.durationSeconds)
    : null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {isOwner && (
          <div className="flex items-center justify-end">
            <Button asChild className="shrink-0">
              <Link href="/painel/membros/videos/novo">
                <Plus className="size-4" />
                Novo vídeo
              </Link>
            </Button>
          </div>
        )}

        {loadError ? (
          <div className="rounded-2xl bg-card p-6" role="alert">
            <p className="text-sm text-destructive">{loadError}</p>
          </div>
        ) : recordings === null ? (
          <div className="flex flex-col gap-10" aria-busy="true" aria-label="Carregando vídeos">
            <div className="min-h-[280px] animate-pulse rounded-3xl bg-card lg:min-h-[320px]" />
            <div className="flex flex-col gap-4">
              <div className="h-6 w-40 animate-pulse rounded-lg bg-card" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="aspect-video animate-pulse rounded-2xl bg-card" />
                <div className="hidden aspect-video animate-pulse rounded-2xl bg-card sm:block" />
                <div className="hidden aspect-video animate-pulse rounded-2xl bg-card sm:block" />
              </div>
            </div>
          </div>
        ) : recordings.length === 0 || !featured ? (
          <div className="flex flex-col items-start gap-4 rounded-3xl bg-card p-8 sm:p-10">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-accent text-foreground">
              <Film className="size-5" aria-hidden />
            </span>
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
                Vídeos de {areaName}
              </h1>
              <p className="max-w-[54ch] text-base text-muted-foreground">
                {isOwner
                  ? "Nenhum vídeo publicado ainda. Suba o primeiro no painel."
                  : "Nenhum vídeo publicado por enquanto. Você recebe um aviso quando sair o próximo."}
              </p>
            </div>
          </div>
        ) : (
          <>
            <section
              aria-label="Vídeo em destaque"
              className="relative flex min-h-[280px] items-end overflow-hidden rounded-3xl bg-card lg:min-h-[320px]"
            >
              {previousFeatured && hasSwitchedFeatured && (
                <div className="pointer-events-none absolute inset-0">
                  <MemberVideoArt
                    recordingId={previousFeatured.id}
                    coverPath={previousFeatured.coverPath}
                    ringSize="lg"
                    aspectClassName="size-full"
                    sizes="(min-width: 1024px) 960px, 100vw"
                    className="rounded-none"
                  />
                </div>
              )}

              <div
                key={featured.id}
                className={
                  hasSwitchedFeatured
                    ? "pointer-events-none absolute inset-0 animate-in fade-in duration-200 transition-opacity"
                    : "pointer-events-none absolute inset-0 transition-opacity duration-200"
                }
              >
                <MemberVideoArt
                  recordingId={featured.id}
                  coverPath={featured.coverPath}
                  ringSize="lg"
                  aspectClassName="size-full"
                  sizes="(min-width: 1024px) 960px, 100vw"
                  priority
                  className="rounded-none"
                />
              </div>

              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/85 via-black/60 to-black/15"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent"
              />

              <div className="relative z-10 flex w-full max-w-xl flex-col gap-3.5 p-6 sm:p-8 lg:p-10">
                {featuredDuration && (
                  <p className="text-sm font-medium text-white/80">{featuredDuration}</p>
                )}

                <h1 className="line-clamp-2 text-3xl font-semibold leading-[1.08] tracking-[-0.03em] text-white break-words sm:text-[2.5rem] lg:text-[3.25rem]">
                  {featured.title}
                </h1>

                {featured.description && (
                  <p className="line-clamp-2 max-w-[54ch] text-sm leading-relaxed text-white/80 sm:text-base">
                    {featured.description}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Link
                    href={memberRecordingPath(creatorSlug, featured.slug)}
                    className="interactive-press inline-flex min-h-11 items-center gap-2 rounded-full bg-secondary px-6 text-sm font-semibold text-secondary-foreground transition-colors hover:bg-secondary/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/30"
                  >
                    <Play className="size-4 fill-current" aria-hidden />
                    Assistir
                  </Link>

                  <button
                    type="button"
                    onClick={scrollToAllVideos}
                    className="interactive-press inline-flex min-h-11 cursor-pointer items-center rounded-full border border-white/20 bg-white/15 px-5 text-sm font-medium text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/30"
                  >
                    Todos os vídeos
                  </button>
                </div>
              </div>
            </section>

            {continueWatchingVideos.length > 0 && (
              <section className="flex flex-col gap-4" aria-labelledby="row-continue-watching">
                <div className="flex items-baseline justify-between gap-4">
                  <h2
                    id="row-continue-watching"
                    className="text-xl font-semibold tracking-[-0.02em] text-foreground"
                  >
                    Continuar assistindo
                  </h2>
                  <span className="hidden text-sm text-muted-foreground mouse:inline">
                    Passe o mouse num vídeo pra ver o destaque
                  </span>
                </div>

                <ul className="-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-2">
                  {continueWatchingVideos.map((recording) => (
                    <li key={recording.id} className="w-[260px] shrink-0 snap-start">
                      <MemberVideoCard
                        recording={recording}
                        creatorSlug={creatorSlug}
                        isNew={isRecentRecording(recording, nowMs)}
                        progress={progressById.get(recording.id)}
                        onMousePreview={handlePreview}
                        sizes="260px"
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="flex flex-col gap-4" aria-labelledby="row-new-videos">
              <div className="flex items-baseline justify-between gap-4">
                <h2
                  id="row-new-videos"
                  className="text-xl font-semibold tracking-[-0.02em] text-foreground"
                >
                  Vídeos novos
                </h2>
                {continueWatchingVideos.length === 0 && (
                  <span className="hidden text-sm text-muted-foreground mouse:inline">
                    Passe o mouse num vídeo pra ver o destaque
                  </span>
                )}
              </div>

              <ul className="-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-2">
                {newVideos.map((recording) => (
                  <li key={recording.id} className="w-[260px] shrink-0 snap-start">
                    <MemberVideoCard
                      recording={recording}
                      creatorSlug={creatorSlug}
                      isNew={isRecentRecording(recording, nowMs)}
                      progress={progressById.get(recording.id)}
                      onMousePreview={handlePreview}
                      sizes="260px"
                    />
                  </li>
                ))}
              </ul>
            </section>

            {topRatedVideos.length >= MIN_TOP_RATED_COUNT && (
              <section className="flex flex-col gap-4" aria-labelledby="row-top-rated">
                <h2
                  id="row-top-rated"
                  className="text-xl font-semibold tracking-[-0.02em] text-foreground"
                >
                  Mais bem avaliados
                </h2>

                <ul className="-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-2">
                  {topRatedVideos.map((recording) => (
                    <li key={recording.id} className="w-[260px] shrink-0 snap-start">
                      <MemberVideoCard
                        recording={recording}
                        creatorSlug={creatorSlug}
                        isNew={isRecentRecording(recording, nowMs)}
                        progress={progressById.get(recording.id)}
                        onMousePreview={handlePreview}
                        sizes="260px"
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section
              ref={allVideosRef}
              id="todos-os-videos"
              className="flex scroll-mt-6 flex-col gap-5"
              aria-labelledby="section-all-videos"
            >
              <h2
                id="section-all-videos"
                className="text-xl font-semibold tracking-[-0.02em] text-foreground"
              >
                Todos os vídeos
              </h2>

              <ul className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
                {recordings.map((recording) => (
                  <li key={recording.id}>
                    <MemberVideoCard
                      recording={recording}
                      creatorSlug={creatorSlug}
                      isNew={isRecentRecording(recording, nowMs)}
                      progress={progressById.get(recording.id)}
                      sizes="(min-width: 1024px) 320px, (min-width: 640px) 50vw, 100vw"
                    />
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
