import type { MemberAreaReview } from "../models/member-area";

export interface ReviewSummary {
  /** Média com uma casa (ex.: 4,7); `null` sem avaliações. */
  average: number | null;
  count: number;
}

export function summarizeReviews(reviews: Pick<MemberAreaReview, "rating">[]): ReviewSummary {
  if (reviews.length === 0) return { average: null, count: 0 };
  const total = reviews.reduce((sum, review) => sum + review.rating, 0);
  return { average: Math.round((total / reviews.length) * 10) / 10, count: reviews.length };
}

/** "Membro há 3 dias", "Membro há 1 mês", "Foi membro por 2 meses". */
export function membershipLabel(memberForDays: number, stillMember: boolean): string {
  const days = Math.max(0, Math.floor(memberForDays));
  const months = Math.floor(days / 30);
  const span =
    months >= 1
      ? `${months} ${months === 1 ? "mês" : "meses"}`
      : `${days} ${days === 1 ? "dia" : "dias"}`;
  return stillMember ? `Membro há ${span}` : `Foi membro por ${span}`;
}

/** "hoje", "ontem", "há 22 dias", "há 3 meses". */
export function reviewAgeLabel(createdAt: Date, now: Date = new Date()): string {
  const days = Math.floor((now.getTime() - createdAt.getTime()) / 86_400_000);
  if (days <= 0) return "hoje";
  if (days === 1) return "ontem";
  if (days < 60) return `há ${days} dias`;
  const months = Math.floor(days / 30);
  return months < 12 ? `há ${months} meses` : `há ${Math.floor(months / 12)} ${months < 24 ? "ano" : "anos"}`;
}

export const MEMBER_AREA_REVIEW_LIMITS = {
  textMin: 10,
  textMax: 2000,
  minMemberDays: 7,
} as const;

export type ReviewBlockReason = "not_logged_in" | "owner" | "never_member" | "too_soon";

export interface ReviewAccess {
  owner: boolean;
  paidSeconds: number | null;
  availableAt: string | null;
}

export function reviewEligibility(access: ReviewAccess | null): {
  canReview: boolean;
  blockReason: ReviewBlockReason | null;
  availableAt?: string;
} {
  if (!access) return { canReview: false, blockReason: "not_logged_in" };
  if (access.owner) return { canReview: false, blockReason: "owner" };
  if (access.paidSeconds === null) return { canReview: false, blockReason: "never_member" };
  if (access.paidSeconds >= MEMBER_AREA_REVIEW_LIMITS.minMemberDays * 86400) {
    return { canReview: true, blockReason: null };
  }
  return { canReview: false, blockReason: "too_soon",
    ...(access.availableAt ? { availableAt: access.availableAt } : {}) };
}

export function validateReview(rating: unknown, text: unknown): string | null {
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return "Escolha uma nota inteira de 1 a 5.";
  }
  const { textMin, textMax } = MEMBER_AREA_REVIEW_LIMITS;
  const length = typeof text === "string" ? Array.from(text.trim()).length : 0;
  return length < textMin || length > textMax
    ? `Escreva entre ${textMin} e ${textMax} caracteres.` : null;
}
