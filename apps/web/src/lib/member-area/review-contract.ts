/**
 * Contrato das avaliações da área de membros (página pública).
 * O Codex implementa as rotas e o `getMemberAreaReviews`; a UI só chama.
 * Mudança aqui passa pelo Claude (coordenador).
 */
import type { MemberAreaReview } from "@vippin/core/models/member-area";

import type { ReviewBlockReason } from "@vippin/core/domain/member-area-review";
export { MEMBER_AREA_REVIEW_LIMITS, type ReviewBlockReason } from "@vippin/core/domain/member-area-review";

/** `GET /api/member-areas/[id]/reviews/mine` — a avaliação da pessoa logada e se ela pode avaliar. */
export interface MyReviewResponse {
  review: MemberAreaReview | null;
  canReview: boolean;
  blockReason: ReviewBlockReason | null;
  /** Com `too_soon`: quando passa a poder. */
  availableAt?: string;
}

/** `PUT /api/member-areas/[id]/reviews/mine` — cria ou edita a própria avaliação. */
export interface UpsertReviewRequest {
  rating: number;
  text: string;
}

/** `DELETE /api/member-areas/[id]/reviews/mine` — apaga a própria avaliação. */

/** `GET /api/member-areas/[id]/reviews` — só o dono: todas, inclusive ocultas (moderação). */
export interface OwnerReviewsResponse {
  items: (MemberAreaReview & { hidden: boolean })[];
}

/** `PATCH /api/member-areas/[id]/reviews/[reviewId]` — só o dono: `{ hidden }` oculta ou mostra. */
export interface ModerateReviewRequest {
  hidden: boolean;
}
