"use client";

import { Star } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { formatRatingAverage } from "@/lib/recordings/format";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import { toast } from "@/lib/toast";
import { validateRecordingStars } from "@vippin/core/domain/recording";
import type { RecordingRatingSummary } from "@vippin/core/models/recording";
import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";

interface RecordingRatingProps {
  recordingId: string;
  isOwner: boolean;
  initialSummary?: RecordingRatingSummary;
}

const STARS = [1, 2, 3, 4, 5] as const;

/**
 * 1–5 star rating widget for viewers with access (hidden for the creator/owner).
 */
export function RecordingRating({
  recordingId,
  isOwner,
  initialSummary,
}: RecordingRatingProps) {
  const [summary, setSummary] = useState<RecordingRatingSummary | null>(initialSummary ?? null);
  const [loading, setLoading] = useState(!initialSummary && !isOwner);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hoveredStar, setHoveredStar] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setSummary(await recordingRepository.getRatingSummary(recordingId));
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Não foi possível carregar a avaliação."
      );
    } finally {
      setLoading(false);
    }
  }, [recordingId]);

  useEffect(() => {
    if (isOwner) return;
    void load();
  }, [isOwner, load]);

  if (isOwner) return null;

  async function handleRate(stars: number) {
    const problem = validateRecordingStars(stars);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      const updated = await recordingRepository.rate(recordingId, stars);
      setSummary(updated);
      toast.success("Avaliação salva.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar sua nota.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-2" aria-label="Carregando avaliação">
        <div className="bg-muted h-5 w-28 animate-pulse rounded-md" />
        <div className="flex gap-2">
          {STARS.map((star) => (
            <div key={star} className="bg-muted size-9 animate-pulse rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-destructive text-sm" role="alert">
          {loadError}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
          Tentar de novo
        </Button>
      </div>
    );
  }

  const activeStars = hoveredStar ?? summary?.mine ?? 0;

  return (
    <section className="flex flex-col gap-3" aria-label="Avaliação da gravação">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-xl font-semibold">
          {summary?.mine ? "Sua nota" : "Avalie esta gravação"}
        </h2>
        {summary && summary.average != null && summary.count > 0 && (
          <p className="text-muted-foreground text-sm tabular-nums">
            Média{" "}
            <span className="text-foreground font-medium">
              {formatRatingAverage(summary.average)}
            </span>{" "}
            ({summary.count} {summary.count === 1 ? "avaliação" : "avaliações"})
          </p>
        )}
      </div>

      <div
        className="flex items-center gap-1"
        onMouseLeave={() => setHoveredStar(null)}
        role="group"
        aria-label="Escolher de 1 a 5 estrelas"
      >
        {STARS.map((star) => {
          const filled = star <= activeStars;
          const selected = summary?.mine === star;
          return (
            <button
              key={star}
              type="button"
              disabled={saving}
              aria-label={`${star} ${star === 1 ? "estrela" : "estrelas"}`}
              aria-pressed={selected}
              onMouseEnter={() => setHoveredStar(star)}
              onFocus={() => setHoveredStar(star)}
              onBlur={() => setHoveredStar(null)}
              onClick={() => void handleRate(star)}
              className={cn(
                "interactive-press flex size-10 cursor-pointer items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50",
                "hover:bg-accent"
              )}
            >
              <Star
                className={cn(
                  "size-6 transition-colors",
                  filled ? "fill-primary text-primary" : "text-muted-foreground"
                )}
                aria-hidden
              />
            </button>
          );
        })}
        {summary?.mine && (
          <span className="text-muted-foreground ml-2 text-sm tabular-nums">
            {summary.mine} de 5
          </span>
        )}
      </div>
    </section>
  );
}
