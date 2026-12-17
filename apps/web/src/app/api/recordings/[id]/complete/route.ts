import { failure, recordingBucket, requireOwner, type RecordingContext } from "@/lib/recordings/recordings-server";
import type { RecordingCompleteResponse } from "@/lib/recordings/api-contract";
import { validateRecordingFile } from "@vippin/core/domain/recording";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

export async function POST(request: Request, context: RecordingContext) {
  const row = await requireOwner(context);
  if (row instanceof Response) return row;
  const duration = (await request.json().catch(() => null))?.durationSeconds;
  if (duration !== null && (!Number.isFinite(duration) || duration < 0 || duration > 2147483647))
    return failure(400, "Duração inválida.");
  if (row.status !== "uploading" || !row.storagePath) return failure(400, "Inicie o envio primeiro.");
  const bucket = recordingBucket();
  const { data } = await bucket.info(row.storagePath);
  if (!data) return failure(400, "Vídeo não encontrado. Conclua o envio.");
  const size = Number(data.metadata?.size ?? data.size);
  const error = validateRecordingFile({ size, type: data.metadata?.mimetype ?? data.contentType ?? "" })
    ?? (!Number.isSafeInteger(size) || size <= 0 ? "Tamanho inválido." : null);
  const patch = error ? { status: "failed" } : {
    status: "ready", size_bytes: size, duration_seconds: duration === null ? null : Math.round(duration),
  };
  const result = await createSupabaseAdminClient().from("recordings").update(patch)
    .eq("id", row.id).eq("status", "uploading").select("id").maybeSingle().throwOnError();
  if (!result.data) return failure(400, "O envio já foi concluído.");
  if (error) {
    await bucket.remove([row.storagePath]);
    return failure(400, error);
  }
  return Response.json({ status: "ready" } satisfies RecordingCompleteResponse);
}
