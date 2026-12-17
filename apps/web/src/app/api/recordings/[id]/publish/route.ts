import { failure, requireOwner, type RecordingContext } from "@/lib/recordings/recordings-server";
import type { RecordingPublishResponse } from "@/lib/recordings/api-contract";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

export async function POST(request: Request, context: RecordingContext) {
  const row = await requireOwner(context);
  if (row instanceof Response) return row;
  const published = (await request.json().catch(() => null))?.published;
  if (typeof published !== "boolean" || row.status !== "ready") return failure(400, "O vídeo precisa estar pronto.");
  // The database dispatches member notifications on the false-to-true transition.
  const publishedAt = published ? row.publishedAt?.toISOString() ?? new Date().toISOString() : null;
  const { data } = await createSupabaseAdminClient().from("recordings")
    .update({ published, published_at: publishedAt }).eq("id", row.id).eq("status", "ready")
    .select("published,published_at").single().throwOnError();
  return Response.json({ published: data.published, publishedAt: data.published_at } satisfies RecordingPublishResponse);
}
