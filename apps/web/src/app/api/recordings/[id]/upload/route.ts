import { failure, requireOwner, type RecordingContext } from "@/lib/recordings/recordings-server";
import type { RecordingUploadRequest, RecordingUploadResponse } from "@/lib/recordings/api-contract";
import { RECORDING_LIMITS, canReplaceRecordingVideo, validateRecordingFile } from "@vippin/core/domain/recording";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { RECORDINGS_BUCKET } from "@vippin/supabase/constants/buckets";

export async function POST(request: Request, context: RecordingContext) {
  const row = await requireOwner(context);
  if (row instanceof Response) return row;
  const body: RecordingUploadRequest = await request.json().catch(() => null);
  if (!body || typeof body.fileName !== "string" || !body.fileName.trim() ||
      !Number.isSafeInteger(body.sizeBytes) || body.sizeBytes <= 0) return failure(400, "Arquivo inválido.");
  const error = validateRecordingFile({ size: body.sizeBytes, type: body.mimeType });
  if (error) return failure(400, error);
  const objectPath = `${row.creatorId}/${row.id}/video.mp4`;
  // Trocar o vídeo de uma gravação pronta volta ela para `uploading` (o RLS
  // do Storage só libera escrita nesse status). Publicada, precisa despublicar.
  if (!canReplaceRecordingVideo(row)) return failure(400, "Despublique a gravação para trocar o vídeo.");
  const { data } = await createSupabaseAdminClient().from("recordings")
    .update({ storage_path: objectPath, status: "uploading" }).eq("id", row.id)
    .eq("published", false).select("id").maybeSingle().throwOnError();
  if (!data) return failure(400, "Despublique a gravação para trocar o vídeo.");
  return Response.json({
    bucket: RECORDINGS_BUCKET, objectPath, chunkSizeBytes: RECORDING_LIMITS.tusChunkSizeBytes,
    tusEndpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
  } satisfies RecordingUploadResponse);
}
