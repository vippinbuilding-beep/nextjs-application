import { reviewError, withReviewSession } from "@/lib/member-area/reviews-server";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; reviewId: string }> }) {
  const { id, reviewId } = await params;
  return withReviewSession(id, "owner", async repository => {
    const body = await request.json().catch(() => null);
    if (typeof body?.hidden !== "boolean") return reviewError("Informe se a avaliação deve ficar oculta.");
    const updated = await repository.moderate(id, reviewId, body.hidden);
    return updated ? Response.json({ ok: true }) : reviewError("Avaliação não encontrada.", 404);
  });
}
