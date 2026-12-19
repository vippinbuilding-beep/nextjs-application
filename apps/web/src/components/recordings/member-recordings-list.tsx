"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { getMemberEventPhase } from "@vippin/core/domain/member-event";
import { CoverTagBadge } from "@/components/member-area/cover-tag-badge";
import { MemberEventArt } from "@/components/member-events/member-event-art";
import { eventCoverTag, newestId, videoCoverTag, type CoverTag } from "@/lib/member-area/cover-tag";
import { HomeHero } from "@/components/recordings/home-hero";
import { HomeShelfRow } from "@/components/recordings/home-shelf";
import {
  isRecentRecording,
  MemberVideoCard,
} from "@/components/recordings/member-video-card";
import { useRecordingProgress } from "@/hooks/use-recording-progress";
import { buildHomeShowcase } from "@/lib/member-area/home-showcase";
import type { HomeShelf, HomeVideoItem } from "@/lib/member-area/home-showcase-contract";
import { formatEventRelativeDateTime } from "@/lib/member-events/format";
import { formatRatingAverage, formatRecordingDuration } from "@/lib/recordings/format";
import { safeProgressPercent } from "@/lib/recordings/progress";
import { memberAgendaPath, memberEventPath } from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";
import type { Recording } from "@vippin/core/models/recording";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";

function videoShelfSubtitle(
  shelfId: "continue" | "recent" | "top-rated",
  item: HomeVideoItem
): string | null {
  if (shelfId === "continue") {
    if (item.progressPercent != null && item.progressPercent > 0) {
      return `${item.progressPercent}% assistido`;
    }
    return formatRecordingDuration(item.recording.durationSeconds);
  }
  if (shelfId === "top-rated") {
    if (item.recording.ratingAverage != null && item.recording.ratingCount > 0) {
      return `${formatRatingAverage(item.recording.ratingAverage)} (${item.recording.ratingCount})`;
    }
    return formatRecordingDuration(item.recording.durationSeconds);
  }
  if (item.progressPercent != null && item.progressPercent >= 100) {
    return "Assistido";
  }
  if (item.progressPercent != null && item.progressPercent > 0) {
    return `${item.progressPercent}% assistido`;
  }
  if (item.isNew) return "Novo";
  return formatRecordingDuration(item.recording.durationSeconds);
}

function EventShelfCard({
  event,
  live,
  creatorSlug,
  now,
  tag,
}: {
  event: MemberEvent;
  live: boolean;
  creatorSlug: string;
  now: Date;
  tag: CoverTag | null;
}) {
  return (
    <Link
      href={memberEventPath(creatorSlug, event.slug)}
      className="group flex flex-col gap-2.5 rounded-xl outline-none focus-visible:ring-4 focus-visible:ring-ring/30"
    >
      <span className="relative block aspect-video w-full overflow-hidden rounded-xl border border-border transition-[border-color] duration-200 mouse:group-hover:border-foreground/30">
        <span className="block size-full transition-transform duration-300 ease-spring-soft mouse:group-hover:scale-[1.03]">
          <MemberEventArt
            eventId={event.id}
            coverPath={event.coverPath}
            fallbackTitle={event.title}
            aspectClassName="size-full"
            sizes="290px"
            className="rounded-none"
          />
        </span>
        <CoverTagBadge tag={tag} />
      </span>

      <span className="flex flex-col gap-1 px-0.5">
        <span className="line-clamp-2 text-base font-semibold leading-snug tracking-[-0.015em] text-foreground break-words">
          {event.title}
        </span>
        {live ? (
          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <span className="bg-member-live size-2 shrink-0 rounded-full" aria-hidden />
            <span>Ao vivo</span>
          </span>
        ) : (
          <time
            dateTime={event.startsAt.toISOString()}
            className="truncate text-sm text-muted-foreground"
          >
            {formatEventRelativeDateTime(event.startsAt, now)}
          </time>
        )}
      </span>
    </Link>
  );
}

/**
 * Member area "Início" (/videos): streaming-style showcase with an edge-to-edge
 * hero carousel, horizontal shelves, and the full "Todos os vídeos" grid below.
 */
/**
 * Last list seen per area, kept while the tab is open: coming back to "Início"
 * shows it at once and refreshes it quietly instead of a skeleton.
 */
const recordingsCache = new Map<string, Recording[]>();

export function MemberRecordingsList() {
  const { areaId, areaName, creatorSlug, isOwner, upcomingEvents } = useCommunity();
  const { progressList, progressById } = useRecordingProgress(areaId);
  const [recordings, setRecordings] = useState<Recording[] | null>(() => recordingsCache.get(areaId) ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [now] = useState(() => new Date());
  const allVideosRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    recordingRepository
      .listPublishedByArea(areaId)
      .then((list) => {
        recordingsCache.set(areaId, list);
        if (!cancelled) {
          setRecordings(list);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled && !recordingsCache.has(areaId)) {
          setLoadError(
            err instanceof Error ? err.message : "Não foi possível carregar os vídeos."
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [areaId]);

  const showcase = useMemo(
    () =>
      buildHomeShowcase({
        recordings: recordings ?? [],
        progressList,
        events: upcomingEvents ?? [],
        now,
      }),
    [recordings, progressList, upcomingEvents, now]
  );

  const scrollToAllVideos = useCallback(() => {
    allVideosRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  if (loadError) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 lg:px-10" role="alert">
          <p className="text-sm text-destructive">{loadError}</p>
        </div>
      </div>
    );
  }

  if (recordings === null) {
    return (
      <div
        className="min-h-0 flex-1 overflow-y-auto"
        aria-busy="true"
        aria-label="Carregando início"
      >
        <div className="min-h-[360px] w-full animate-pulse bg-muted sm:min-h-[420px] lg:min-h-[460px]" />
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-5 py-10 sm:px-8 lg:px-10">
          <div className="flex flex-col gap-4">
            <div className="h-7 w-48 animate-pulse rounded-lg bg-muted" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="aspect-video animate-pulse rounded-xl bg-muted" />
              <div className="hidden aspect-video animate-pulse rounded-xl bg-muted sm:block" />
              <div className="hidden aspect-video animate-pulse rounded-xl bg-muted sm:block" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isEmpty =
    recordings.length === 0 && showcase.hero.length === 0 && showcase.shelves.length === 0;

  if (isEmpty) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-5 px-5 py-16 sm:px-8 sm:py-24 lg:px-10">
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground sm:text-3xl">
            {areaName}
          </h1>
          <p className="max-w-[48ch] text-base text-muted-foreground">
            {isOwner
              ? "Publique seu primeiro vídeo ou marque uma live para começar."
              : "Nenhum vídeo ou live por enquanto."}
          </p>
          {isOwner && (
            <div className="flex flex-wrap items-center gap-5 pt-1">
              <Button asChild>
                <Link href="/painel/membros/videos/novo">
                  <Plus className="size-4" />
                  Novo vídeo
                </Link>
              </Button>
              <Link
                href={memberAgendaPath(creatorSlug)}
                className="text-link rounded-md text-sm font-medium outline-none hover:underline focus-visible:ring-4 focus-visible:ring-ring/30"
              >
                Ver agenda
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  const nowMs = now.getTime();
  const newestVideoId = newestId(recordings ?? [], (r) => r.publishedAt ?? r.createdAt);
  const newestEventId = newestId(upcomingEvents ?? [], (e) => e.createdAt);

  function renderShelf(shelf: HomeShelf) {
    if (shelf.id === "events") {
      return (
        <HomeShelfRow
          key={shelf.id}
          id={shelf.id}
          title={shelf.title}
          seeAllHref={memberAgendaPath(creatorSlug)}
        >
          {shelf.items.map(({ event, live }) => (
            <li key={event.id} className="w-[260px] shrink-0 snap-start sm:w-[290px]">
              <EventShelfCard
                event={event}
                live={live}
                creatorSlug={creatorSlug}
                now={now}
                tag={eventCoverTag(live ? "live" : getMemberEventPhase(event, now), event.id === newestEventId)}
              />
            </li>
          ))}
        </HomeShelfRow>
      );
    }

    const showProgressBar = shelf.id === "continue";
    const onSeeAll =
      shelf.id === "recent" && recordings && recordings.length > 0
        ? scrollToAllVideos
        : undefined;

    return (
      <HomeShelfRow key={shelf.id} id={shelf.id} title={shelf.title} onSeeAll={onSeeAll}>
        {shelf.items.map((item) => (
          <li key={item.recording.id} className="w-[260px] shrink-0 snap-start sm:w-[290px]">
            <MemberVideoCard
              recording={item.recording}
              creatorSlug={creatorSlug}
              subtitle={videoShelfSubtitle(shelf.id, item)}
              progressPercent={showProgressBar ? item.progressPercent : null}
              sizes="290px"
              tag={videoCoverTag(item.recording.id === newestVideoId)}
            />
          </li>
        ))}
      </HomeShelfRow>
    );
  }

  return (
    <div className="min-h-0 flex-1">
      {showcase.hero.length > 0 && (
        <HomeHero slides={showcase.hero} creatorSlug={creatorSlug} now={now} />
      )}

      {/* Apple TV style: the first shelf rises over the bottom of the hero. */}
      <div
        className={cn(
          "relative z-20 mx-auto flex w-full max-w-6xl flex-col gap-12 px-5 pb-10 sm:px-8 sm:pb-12 lg:px-10",
          showcase.hero.length > 0 ? "-mt-36 sm:-mt-40 lg:-mt-44" : "pt-10 sm:pt-12",
        )}
      >
        {showcase.shelves.map(renderShelf)}

        {recordings.length > 0 ? (
          <section
            ref={allVideosRef}
            id="todos-os-videos"
            className="flex scroll-mt-[calc(var(--member-tabs-h)+1.5rem)] flex-col gap-5"
            aria-labelledby="section-all-videos"
          >
            <div className="flex items-center justify-between gap-4">
              <h2
                id="section-all-videos"
                className="text-xl font-semibold tracking-[-0.02em] text-foreground sm:text-2xl"
              >
                Todos os vídeos
              </h2>

              {isOwner && (
                <Button asChild variant="outline" size="sm" className="shrink-0 shadow-none">
                  <Link href="/painel/membros/videos/novo">
                    <Plus className="size-4" />
                    Novo vídeo
                  </Link>
                </Button>
              )}
            </div>

            <ul className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {recordings.map((recording) => {
                const progress = progressById.get(recording.id);
                const percent = safeProgressPercent(progress, recording.durationSeconds);
                const subtitle = progress?.completed
                  ? "Assistido"
                  : percent != null && percent > 0
                    ? `${percent}% assistido`
                    : isRecentRecording(recording, nowMs)
                      ? "Novo"
                      : formatRecordingDuration(recording.durationSeconds);

                return (
                  <li key={recording.id}>
                    <MemberVideoCard
                      recording={recording}
                      creatorSlug={creatorSlug}
                      subtitle={subtitle}
                      progressPercent={percent && !progress?.completed ? percent : null}
                      tag={videoCoverTag(recording.id === newestVideoId)}
                      sizes="(min-width: 1024px) 340px, (min-width: 640px) 50vw, 100vw"
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          isOwner && (
            <section className="flex flex-col items-start gap-3">
              <p className="text-base text-muted-foreground">Nenhum vídeo publicado ainda.</p>
              <Button asChild variant="outline" size="sm" className="shadow-none">
                <Link href="/painel/membros/videos/novo">
                  <Plus className="size-4" />
                  Novo vídeo
                </Link>
              </Button>
            </section>
          )
        )}
      </div>
    </div>
  );
}
