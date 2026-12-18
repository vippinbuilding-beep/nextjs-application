import { Star } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { RecordingBuyPanel } from "@/components/recordings/recording-buy-panel";
import { parseCreatorSlug } from "@/lib/public-page-data";
import {
  formatRatingAverage,
  formatRecordingDuration,
} from "@/lib/recordings/format";
import { getRecordingForViewer } from "@/lib/recordings/recordings-server";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { PageShell } from "@vippin/ui/page-shell";

interface PublicRecordingPageProps {
  params: Promise<{ creator: string; gravacao: string }>;
}

export async function generateMetadata({
  params,
}: PublicRecordingPageProps): Promise<Metadata> {
  const { creator, gravacao } = await params;
  const result = await getRecordingForViewer(
    parseCreatorSlug(creator),
    decodeURIComponent(gravacao)
  );
  if (!result) return { title: "Gravação não encontrada" };

  const { publicRecording } = result;
  return {
    title: `${publicRecording.title} — ${publicRecording.creatorName}`,
    description:
      publicRecording.description?.slice(0, 160) ??
      `Assista à gravação de ${publicRecording.creatorName} no Vippin.`,
  };
}

/**
 * Public recording storefront and single-screen Pix checkout page.
 * Viewers with access see the video player, rating and comments immediately.
 */
export default async function PublicRecordingPage({ params }: PublicRecordingPageProps) {
  const { creator, gravacao } = await params;
  const result = await getRecordingForViewer(
    parseCreatorSlug(creator),
    decodeURIComponent(gravacao)
  );
  if (!result) notFound();

  const { publicRecording, access } = result;
  const duration = formatRecordingDuration(publicRecording.durationSeconds);

  return (
    <LayoutBackground element="main" className="min-h-svh">
      <PageShell>
        <div className="flex flex-col gap-10">
          <header className="flex flex-col gap-3">
            <Link
              href={`/@${publicRecording.creatorSlug}`}
              className="text-muted-foreground hover:text-foreground w-fit text-sm font-medium transition-colors"
            >
              {publicRecording.creatorName}
            </Link>

            <h1 className="text-3xl font-semibold tracking-[-0.025em] break-words sm:text-5xl">
              {publicRecording.title}
            </h1>

            {(duration || (publicRecording.ratingAverage != null && publicRecording.ratingCount > 0)) && (
              <div className="text-muted-foreground flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                {duration && <span>{duration}</span>}
                {publicRecording.ratingAverage != null && publicRecording.ratingCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Star className="fill-primary text-primary size-4" aria-hidden />
                    <span className="text-foreground font-medium">
                      {formatRatingAverage(publicRecording.ratingAverage)}
                    </span>
                    <span>
                      ({publicRecording.ratingCount}{" "}
                      {publicRecording.ratingCount === 1 ? "avaliação" : "avaliações"})
                    </span>
                  </span>
                )}
              </div>
            )}
          </header>

          <RecordingBuyPanel publicRecording={publicRecording} initialAccess={access} />
        </div>
      </PageShell>
    </LayoutBackground>
  );
}
