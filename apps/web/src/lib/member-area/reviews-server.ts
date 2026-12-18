import "server-only";

import type { MemberAreaReview } from "@vippin/core/models/member-area";
import type { MemberAreaReviewRepository } from "@vippin/core/repositories/member-area-review-repository";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { SupabaseMemberAreaReviewRepository } from "@vippin/supabase/infrastructure/supabase/supabase-member-area-review-repository";

export async function getMemberAreaReviews(areaId: string): Promise<MemberAreaReview[]> {
  const repository = new SupabaseMemberAreaReviewRepository(await createSupabaseServerClient());
  return repository.listPublic(areaId);
}

export function reviewError(error: string, status = 400) {
  return Response.json({ error }, { status });
}

export async function withReviewSession(
  areaId: string,
  scope: "readMine" | "writeMine" | "owner",
  handler: (repository: MemberAreaReviewRepository, userId: string) => Promise<Response>,
) {
  try {
    const client = await createSupabaseServerClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) {
      if (scope === "readMine") {
        return Response.json({ review: null, canReview: false, blockReason: "not_logged_in" });
      }
      return reviewError("Entre na sua conta.", 401);
    }
    if (scope === "owner") {
      const { data, error } = await client.from("member_areas").select("id")
        .eq("id", areaId).eq("creator_id", user.id).maybeSingle();
      if (error) throw error;
      if (!data) return reviewError("Área não encontrada.", 404);
    }
    return await handler(new SupabaseMemberAreaReviewRepository(client), user.id);
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === "22P02") return reviewError("Identificador inválido.");
    if (code === "42501") return reviewError("Você não pode realizar esta ação.", 403);
    if (code === "23514") return reviewError("Avaliação inválida.");
    console.error("[member-area-reviews]", error);
    return reviewError("Não foi possível processar as avaliações. Tente novamente.", 500);
  }
}
