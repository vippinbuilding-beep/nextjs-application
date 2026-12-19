"use client";

import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { MemberEventArt } from "@/components/member-events/member-event-art";
import { MemberVideoArt } from "@/components/recordings/member-video-art";
import type { HomeHeroSlide } from "@/lib/member-area/home-showcase-contract";
import { formatEventRelativeDateTime } from "@/lib/member-events/format";
import { pollMeetLink } from "@/lib/member-events/meet-link-poll";
import { formatRecordingDuration, memberRecordingPath } from "@/lib/recordings/format";
import { memberEventPath } from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { memberEventRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";

export interface HomeHeroProps {
  slides: HomeHeroSlide[];
  creatorSlug: string;
  now: Date;
}

function slideKey(slide: HomeHeroSlide): string {
  return slide.kind === "event" ? `event:${slide.event.id}` : `video:${slide.recording.id}`;
}

function HeroLiveAction({ event, creatorSlug }: { event: MemberEvent; creatorSlug: string }) {
  const [meetUrl, setMeetUrl] = useState<string | null>(null);

  useEffect(() => {
    setMeetUrl(null);
    return pollMeetLink(() => memberEventRepository.getMeetLink(event.id), setMeetUrl);
  }, [event.id]);

  const eventHref = memberEventPath(creatorSlug, event.slug);
  return (
    <Button asChild size="lg">
      {meetUrl ? (
        <a href={meetUrl} target="_blank" rel="noopener noreferrer">
          Entrar na live
        </a>
      ) : (
        <Link href={eventHref}>Entrar na live</Link>
      )}
    </Button>
  );
}

/**
 * Edge-to-edge hero showcase at the top of the member area "Início" tab.
 * Cross-fades slides via CSS opacity without auto-advancing.
 */
export function HomeHero({ slides, creatorSlug, now }: HomeHeroProps) {
  const [rawIndex, setRawIndex] = useState(0);
  const [hasSwitched, setHasSwitched] = useState(false);

  if (slides.length === 0) return null;

  const activeIndex = rawIndex < slides.length ? rawIndex : 0;
  const activeSlide = slides[activeIndex]!;
  const hasMultiple = slides.length > 1;

  function goTo(index: number) {
    const next = (index + slides.length) % slides.length;
    if (next === activeIndex) return;
    setRawIndex(next);
    setHasSwitched(true);
  }

  const title =
    activeSlide.kind === "event" ? activeSlide.event.title : activeSlide.recording.title;
  const description =
    activeSlide.kind === "event"
      ? activeSlide.event.description
      : activeSlide.recording.description;
  const videoDuration =
    activeSlide.kind === "video"
      ? formatRecordingDuration(activeSlide.recording.durationSeconds)
      : null;
  const videoProgress =
    activeSlide.kind === "video" &&
    activeSlide.progressPercent != null &&
    activeSlide.progressPercent > 0
      ? activeSlide.progressPercent
      : null;

  return (
    <section
      aria-label="Destaques"
      className="relative flex min-h-[460px] w-full items-end overflow-hidden bg-background sm:min-h-[540px] lg:min-h-[600px]"
    >
      {slides.map((slide, index) => {
        const isActive = index === activeIndex;
        return (
          <div
            key={slideKey(slide)}
            aria-hidden={!isActive}
            className={cn(
              "pointer-events-none absolute inset-0 transition-opacity duration-500 ease-spring-soft",
              isActive ? "opacity-100" : "opacity-0"
            )}
          >
            {slide.kind === "event" ? (
              <MemberEventArt
                eventId={slide.event.id}
                coverPath={slide.event.coverPath}
                aspectClassName="size-full"
                sizes="(min-width: 1280px) 1040px, 100vw"
                priority={index === 0}
                className="rounded-none"
              />
            ) : (
              <MemberVideoArt
                recordingId={slide.recording.id}
                coverPath={slide.recording.coverPath}
                aspectClassName="size-full"
                sizes="(min-width: 1280px) 1040px, 100vw"
                priority={index === 0}
                className="rounded-none"
              />
            )}
          </div>
        );
      })}

      {/* Black scrim only at bottom and left for text readability. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/85 via-black/45 to-transparent"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-background via-background/60 to-transparent dark:via-black/50"
      />
      {/* Soft top edge: the cover fades into the page instead of a hard line under the tabs. */}
      <div
        aria-hidden
        className="from-background/50 pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b to-transparent"
      />

      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 pt-24 pb-44 sm:flex-row sm:items-end sm:justify-between sm:px-8 sm:pb-48 lg:px-10 lg:pb-52">
        <div
          key={slideKey(activeSlide)}
          className={cn(
            "flex max-w-xl flex-col gap-3.5",
            hasSwitched && "animate-in fade-in duration-300"
          )}
        >
          {activeSlide.kind === "event" ? (
            activeSlide.live ? (
              <p className="inline-flex items-center gap-2 text-sm font-medium text-white">
                <span className="bg-member-live size-2 rounded-full" aria-hidden />
                <span>Ao vivo agora</span>
              </p>
            ) : (
              <time
                dateTime={activeSlide.event.startsAt.toISOString()}
                className="text-sm font-medium text-white/80"
              >
                {formatEventRelativeDateTime(activeSlide.event.startsAt, now)}
              </time>
            )
          ) : (
            (videoDuration || videoProgress !== null) && (
              <p className="flex flex-wrap items-center gap-3 text-sm font-medium text-white/80 tabular-nums">
                {videoDuration && <span>{videoDuration}</span>}
                {videoProgress !== null && <span>{videoProgress}% assistido</span>}
              </p>
            )
          )}

          <h1 className="line-clamp-2 text-3xl font-semibold leading-[1.08] tracking-[-0.03em] text-white break-words sm:text-4xl lg:text-[2.75rem]">
            {title}
          </h1>

          {description && (
            <p className="line-clamp-2 max-w-[52ch] text-base leading-relaxed text-white/75">
              {description}
            </p>
          )}

          <div className="pt-2">
            {activeSlide.kind === "event" ? (
              activeSlide.live ? (
                <HeroLiveAction event={activeSlide.event} creatorSlug={creatorSlug} />
              ) : (
                <Button asChild size="lg">
                  <Link href={memberEventPath(creatorSlug, activeSlide.event.slug)}>
                    Ver live
                  </Link>
                </Button>
              )
            ) : (
              <Button asChild size="lg">
                <Link href={memberRecordingPath(creatorSlug, activeSlide.recording.slug)}>
                  <Play className="size-4 fill-current" aria-hidden />
                  {videoProgress !== null ? "Continuar" : "Assistir"}
                </Link>
              </Button>
            )}
          </div>
        </div>

        {hasMultiple && (
          <div className="flex items-center justify-between gap-4 sm:justify-end">
            <div
              className="flex items-center gap-1 rounded-full border border-white/15 bg-black/55 px-2 py-1"
              role="group"
              aria-label="Escolher destaque"
            >
              {slides.map((slide, index) => {
                const isActive = index === activeIndex;
                return (
                  <button
                    key={slideKey(slide)}
                    type="button"
                    onClick={() => goTo(index)}
                    aria-label={`Destaque ${index + 1} de ${slides.length}`}
                    aria-current={isActive ? "true" : undefined}
                    className="flex size-6 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-ring/30"
                  >
                    <span
                      className={cn(
                        "block size-2 rounded-full bg-white transition-[opacity,transform] duration-200 ease-spring-soft",
                        isActive ? "scale-125 opacity-100" : "opacity-35 hover:opacity-65"
                      )}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => goTo(activeIndex - 1)}
                aria-label="Destaque anterior"
                className="flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/55 text-white/85 outline-none transition-[background-color,border-color,color,transform] duration-150 hover:border-white/30 hover:bg-black/80 hover:text-white active:scale-[.96] focus-visible:ring-4 focus-visible:ring-ring/30"
              >
                <ChevronLeft className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => goTo(activeIndex + 1)}
                aria-label="Próximo destaque"
                className="flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/55 text-white/85 outline-none transition-[background-color,border-color,color,transform] duration-150 hover:border-white/30 hover:bg-black/80 hover:text-white active:scale-[.96] focus-visible:ring-4 focus-visible:ring-ring/30"
              >
                <ChevronRight className="size-4" aria-hidden />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
