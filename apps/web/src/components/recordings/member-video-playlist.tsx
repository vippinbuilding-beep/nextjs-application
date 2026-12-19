"use client";

import Link from "next/link";

import { MemberVideoArt } from "@/components/recordings/member-video-art";
import { safeProgressPercent } from "@/lib/recordings/progress";
import {
  formatRecordingDuration,
  memberRecordingPath,
} from "@/lib/recordings/format";
import type { Recording, RecordingProgress } from "@vippin/core/models/recording";
import { cn } from "@vippin/ui/lib/utils";

export interface MemberVideoPlaylistProps {
  areaName: string;
  creatorSlug: string;
  currentRecordingId: string;
  recordings: Recording[] | null;
  progressById?: ReadonlyMap<string, RecordingProgress>;
  loadError: string | null;
}

/**
 * Right-hand video playlist for the focus watch page (stacks below tabs on mobile).
 * Highlights the currently playing video with `bg-card` and "Assistindo agora".
 */
export function MemberVideoPlaylist({
  areaName,
  creatorSlug,
  currentRecordingId,
  recordings,
  progressById,
  loadError,
}: MemberVideoPlaylistProps) {
  return (
    <aside
      aria-label={`Mais vídeos de ${areaName}`}
      className="flex w-full shrink-0 flex-col border-t border-border bg-sidebar lg:w-[340px] lg:overflow-y-auto lg:border-t-0 lg:border-l"
    >
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <h2 className="px-1 text-base font-semibold tracking-[-0.015em] text-foreground">
          Mais vídeos de {areaName}
        </h2>

        {loadError ? (
          <p className="px-1 text-sm text-muted-foreground" role="alert">
            {loadError}
          </p>
        ) : recordings === null ? (
          <div className="flex flex-col gap-2" aria-busy="true" aria-label="Carregando lista de vídeos">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="flex items-center gap-3 rounded-2xl p-2">
                <div className="aspect-video w-28 shrink-0 animate-pulse rounded-xl bg-card" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="h-4 w-4/5 animate-pulse rounded bg-card" />
                  <div className="h-3 w-1/3 animate-pulse rounded bg-card" />
                </div>
              </div>
            ))}
          </div>
        ) : recordings.length === 0 ? (
          <p className="px-1 text-sm text-muted-foreground">
            Nenhum outro vídeo publicado ainda.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {recordings.map((item) => {
              const isCurrent = item.id === currentRecordingId;
              const duration = formatRecordingDuration(item.durationSeconds);
              const progress = progressById?.get(item.id);
              const percent = safeProgressPercent(progress, item.durationSeconds);

              return (
                <li key={item.id}>
                  <Link
                    href={memberRecordingPath(creatorSlug, item.slug)}
                    aria-current={isCurrent ? "page" : undefined}
                    className={cn(
                      "group flex min-h-14 items-start gap-3 rounded-2xl p-2.5 transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring/30",
                      isCurrent ? "bg-card" : "hover:bg-accent/70"
                    )}
                  >
                    <div className="w-28 shrink-0">
                      <MemberVideoArt
                        recordingId={item.id}
                        coverPath={item.coverPath}
                        progressPercent={percent}
                        sizes="112px"
                        className="rounded-xl"
                      />
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
                      <span className="line-clamp-2 text-sm font-medium leading-snug text-foreground break-words">
                        {item.title}
                      </span>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                        {isCurrent ? (
                          <span className="font-medium text-foreground dark:text-primary">
                            Assistindo agora
                          </span>
                        ) : progress?.completed ? (
                          <span className="text-muted-foreground">Visto</span>
                        ) : percent != null && percent > 0 ? (
                          <span className="font-medium text-foreground tabular-nums dark:text-primary">
                            {percent}% visto
                          </span>
                        ) : null}
                        {duration && (
                          <span className="text-muted-foreground">{duration}</span>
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
    </aside>
  );
}
