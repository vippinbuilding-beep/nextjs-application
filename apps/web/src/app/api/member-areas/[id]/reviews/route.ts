import type { OwnerReviewsResponse } from "@/lib/member-area/review-contract";
import { withReviewSession } from "@/lib/member-area/reviews-server";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withReviewSession(id, "owner", async repository =>
    Response.json({ items: await repository.listForOwner(id) } satisfies OwnerReviewsResponse)
  );
}
