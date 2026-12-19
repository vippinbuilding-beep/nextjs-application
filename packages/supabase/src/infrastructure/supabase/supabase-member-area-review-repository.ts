import type { SupabaseClient } from "@supabase/supabase-js";
import type { MemberAreaReview } from "@vippin/core/models/member-area";
import type { MemberAreaReviewRepository } from "@vippin/core/repositories/member-area-review-repository";

interface ReviewRow {
  id: string;
  rating: number;
  text: string;
  created_at: string;
  member_for_days: number;
  still_member: boolean;
  author_id: string;
  author_name: string;
  avatar_path: string | null;
  avatar_url: string | null;
}

export function toMemberAreaReview(row: ReviewRow): MemberAreaReview {
  return {
    id: row.id, rating: row.rating, text: row.text, createdAt: new Date(row.created_at),
    memberForDays: row.member_for_days, stillMember: row.still_member,
    author: {
      id: row.author_id, name: row.author_name,
      avatarPath: row.avatar_path ?? undefined, avatarUrl: row.avatar_url ?? undefined,
    },
  };
}

export class SupabaseMemberAreaReviewRepository implements MemberAreaReviewRepository {
  constructor(private readonly client: SupabaseClient) {}

  async listPublic(areaId: string) {
    const { data, error } = await this.client.rpc("get_member_area_reviews", { p_area_id: areaId });
    if (error) throw error;
    return (data as ReviewRow[]).map(toMemberAreaReview);
  }

  async listForOwner(areaId: string) {
    const { data, error } = await this.client.rpc("get_member_area_owner_reviews", { p_area_id: areaId });
    if (error) throw error;
    return (data as (ReviewRow & { hidden: boolean })[]).map(row => ({
      ...toMemberAreaReview(row), hidden: row.hidden,
    }));
  }

  async getMine(areaId: string) {
    const { data, error } = await this.client.rpc("get_my_member_area_review", { p_area_id: areaId });
    if (error) throw error;
    return data && { access: data.access, review: data.review ? toMemberAreaReview(data.review) : null };
  }

  async save(areaId: string, userId: string, rating: number, text: string) {
    const { error } = await this.client.from("member_area_reviews").upsert({
      area_id: areaId, user_id: userId, rating, text,
    }, { onConflict: "area_id,user_id" });
    if (error) throw error;
  }

  async remove(areaId: string, userId: string) {
    const { error } = await this.client.from("member_area_reviews").delete()
      .eq("area_id", areaId).eq("user_id", userId);
    if (error) throw error;
  }

  async moderate(areaId: string, reviewId: string, hidden: boolean) {
    const { data, error } = await this.client.from("member_area_reviews").update({ hidden })
      .eq("area_id", areaId).eq("id", reviewId).select("id").maybeSingle();
    if (error) throw error;
    return !!data;
  }
}
