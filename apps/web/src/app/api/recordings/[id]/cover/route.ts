import { currentUserId, failure, readRecording, recordingBucket, requireOwner, signedRedirect, type RecordingContext } from "@/lib/recordings/recordings-server";
import { THUMBNAIL_MAX_SIZE } from "@/lib/products";
import type { RecordingCoverUploadRequest, RecordingCoverUploadResponse } from "@/lib/recordings/api-contract";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

const extensions = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]]);

export async function POST(request: Request, context: RecordingContext) {
  const row = await requireOwner(context);
  if (row instanceof Response) return row;
  const body: RecordingCoverUploadRequest = await request.json().catch(() => null);
  const extension = extensions.get(body?.mimeType);
  if (!extension || typeof body.fileName !== "string" || !Number.isSafeInteger(body.sizeBytes) ||
      body.sizeBytes <= 0 || body.sizeBytes > THUMBNAIL_MAX_SIZE) return failure(400, "Envie uma capa PNG, JPEG ou WebP de até 50 MB.");
  const objectPath = `${row.creatorId}/${row.id}/cover-${crypto.randomUUID()}.${extension}`;
  const { data } = await recordingBucket().createSignedUploadUrl(objectPath);
  if (!data) return failure(400, "Não foi possível preparar o envio da capa.");
  await createSupabaseAdminClient().from("recordings").update({ cover_path: objectPath }).eq("id", row.id).throwOnError();
  return Response.json({ objectPath, signedUrl: data.signedUrl, token: data.token } satisfies RecordingCoverUploadResponse);
}

export async function GET(_: Request, context: RecordingContext) {
  const row = await readRecording((await context.params).id);
  if (!row?.coverPath || (!row.published && row.creatorId !== await currentUserId())) return failure(404);
  const { data } = await recordingBucket().info(row.coverPath);
  if (!data || !extensions.has(data.metadata?.mimetype ?? data.contentType ?? "") ||
      Number(data.metadata?.size ?? data.size) > THUMBNAIL_MAX_SIZE) return failure(404);
  return signedRedirect(row.coverPath);
}
