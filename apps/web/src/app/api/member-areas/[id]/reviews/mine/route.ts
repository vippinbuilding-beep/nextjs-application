import { reviewEligibility, validateReview } from "@vippin/core/domain/member-area-review";
import type { MyReviewResponse } from "@/lib/member-area/review-contract";
import { reviewError, withReviewSession } from "@/lib/member-area/reviews-server";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  return withReviewSession(id, "readMine", async repository => {
    const mine = await repository.getMine(id);
    if (!mine) return reviewError("Área não encontrada.", 404);
    return Response.json({ review: mine.review, ...reviewEligibility(mine.access) } satisfies MyReviewResponse);
  });
}

export async function PUT(request: Request, { params }: Context) {
  const { id } = await params;
  return withReviewSession(id, "writeMine", async (repository, userId) => {
    const body = await request.json().catch(() => null);
    const error = validateReview(body?.rating, body?.text);
    if (error) return reviewError(error);
    const mine = await repository.getMine(id);
    if (!mine) return reviewError("Área não encontrada.", 404);
    const eligibility = reviewEligibility(mine.access);
    if (!eligibility.canReview) {
      return Response.json({ error: "Você não pode avaliar esta área.", ...eligibility }, { status: 403 });
    }
    await repository.save(id, userId, body.rating, body.text.trim());
    return Response.json({ ok: true });
  });
}

export async function DELETE(_request: Request, { params }: Context) {
  const { id } = await params;
  return withReviewSession(id, "writeMine", async (repository, userId) => {
    await repository.remove(id, userId);
    return Response.json({ ok: true });
  });
}
