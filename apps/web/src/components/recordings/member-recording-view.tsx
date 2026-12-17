"use client";

import { ArrowLeft, Pencil } from "lucide-react";
import Link from "next/link";

import { RecordingComments } from "@/components/recordings/recording-comments";
import { getRecordingCoverUrl } from "@/components/recordings/recording-cover";
import { RecordingRating } from "@/components/recordings/recording-rating";
import { RecordingVideoPlayer } from "@/components/recordings/recording-video-player";
import {
  formatRecordingDuration,
  memberRecordingsListPath,
} from "@/lib/recordings/format";
import type { Recording, RecordingAccess } from "@vippin/core/models/recording";
import { Button } from "@vippin/ui/button";

interface MemberRecordingViewProps {
  recording: Recording;
  access: RecordingAccess;
  creatorSlug: string;
  /** Optional slot for rating + comments (Task F3). */
  engagementSlot?: React.ReactNode;
}

/** Member area recording watch page: player, title, description and engagement below. */
export function MemberRecordingView({
  recording,
  access,
  creatorSlug,
  engagementSlot,
}: MemberRecordingViewProps) {
  const isOwner = access === "owner";
  const duration = formatRecordingDuration(recording.durationSeconds);
  const poster = recording.coverPath
    ? getRecordingCoverUrl(recording.id, recording.coverPath)
    : null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-5 py-6 sm:px-8 sm:py-8">
        <div className="flex items-center justify-between gap-3">
          <Button asChild variant="ghost" className="-ml-3 w-fit">
            <Link href={memberRecordingsListPath(creatorSlug)}>
              <ArrowLeft className="size-4" />
              Gravações
            </Link>
          </Button>

          {isOwner && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/painel/membros/gravacoes/${recording.id}`}>
                <Pencil className="size-4" />
                Editar
              </Link>
            </Button>
          )}
        </div>

        <article className="flex flex-col gap-10">
          <RecordingVideoPlayer recordingId={recording.id} poster={poster} />

          <header className="flex flex-col gap-3">
            <h1 className="text-3xl font-semibold tracking-[-0.025em] break-words sm:text-4xl">
              {recording.title}
            </h1>
            {duration && <p className="text-muted-foreground text-sm">{duration}</p>}
          </header>

          {recording.description && (
            <section className="flex flex-col gap-3">
              <h2 className="text-xl font-semibold">Sobre a gravação</h2>
              <p className="max-w-[65ch] text-base leading-relaxed whitespace-pre-line break-words sm:text-lg">
                {recording.description}
              </p>
            </section>
          )}

          {engagementSlot ?? (
            <div className="flex flex-col gap-12 border-t border-border pt-10">
              <RecordingRating
                recordingId={recording.id}
                isOwner={isOwner}
                initialSummary={
                  recording.ratingAverage != null
                    ? { average: recording.ratingAverage, count: recording.ratingCount }
                    : undefined
                }
              />
              <RecordingComments recordingId={recording.id} isOwner={isOwner} />
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
