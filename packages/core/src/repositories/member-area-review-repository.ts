import type { ReviewAccess } from "../domain/member-area-review";
import type { MemberAreaReview } from "../models/member-area";

export interface MemberAreaReviewRepository {
  listPublic(areaId: string): Promise<MemberAreaReview[]>;
  listForOwner(areaId: string): Promise<(MemberAreaReview & { hidden: boolean })[]>;
  getMine(areaId: string): Promise<{ access: ReviewAccess; review: MemberAreaReview | null } | null>;
  save(areaId: string, userId: string, rating: number, text: string): Promise<void>;
  remove(areaId: string, userId: string): Promise<void>;
  moderate(areaId: string, reviewId: string, hidden: boolean): Promise<boolean>;
}
