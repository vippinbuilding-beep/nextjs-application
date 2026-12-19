import { Star } from "lucide-react";

import { ReviewText } from "@/components/member-area/presentation/review-text";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  membershipLabel,
  reviewAgeLabel,
  summarizeReviews,
} from "@vippin/core/domain/member-area-review";
import type { MemberAreaReview } from "@vippin/core/models/member-area";
import { cn } from "@vippin/ui/lib/utils";

interface ReviewsSectionProps {
  reviews: MemberAreaReview[];
}

function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span
      className={cn("flex items-center gap-0.5", className)}
      aria-label={`${rating} de 5 estrelas`}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          aria-hidden
          className={cn(
            "size-4",
            star <= rating ? "fill-current" : "text-muted-foreground/40",
          )}
        />
      ))}
    </span>
  );
}

/** Avaliações do público, logo abaixo da descrição da área. */
export function ReviewsSection({ reviews }: ReviewsSectionProps) {
  const summary = summarizeReviews(reviews);
  if (summary.average === null) return null;

  return (
    <section className="flex flex-col gap-6" aria-labelledby="avaliacoes">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Star className="size-6 fill-current" aria-hidden />
        <h2 id="avaliacoes" className="text-2xl font-semibold tracking-tight">
          {summary.average.toLocaleString("pt-BR", {
            minimumFractionDigits: 1,
          })}
        </h2>
        <span className="text-muted-foreground text-lg">
          {summary.count} {summary.count === 1 ? "avaliação" : "avaliações"}
        </span>
      </div>

      <ul className="flex flex-col gap-3">
        {reviews.map((review) => (
          <li key={review.id} className="flex items-start gap-3.5">
            <UserAvatar
              userId={review.author.id}
              name={review.author.name}
              avatarPath={review.author.avatarPath}
              avatarUrl={review.author.avatarUrl}
              size="md"
            />
            <div className="bg-card border-border flex min-w-0 flex-1 flex-col gap-2 rounded-2xl border p-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">{review.author.name}</span>
                <Stars rating={review.rating} />
              </div>
              <ReviewText text={review.text} />
              <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span>{reviewAgeLabel(review.createdAt)}</span>
                <span>
                  {membershipLabel(review.memberForDays, review.stillMember)}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
