import { recordingVideoUrlTtlSeconds } from "@vippin/core/domain/recording";
import { currentUserId, failure, getRecordingAccess, readRecording, signedRedirect, type RecordingContext } from "@/lib/recordings/recordings-server";

export async function GET(_: Request, context: RecordingContext) {
  const user = await currentUserId();
  if (!user) return failure(401, "Entre na sua conta.");
  const { id } = await context.params;
  const recording = await readRecording(id);
  if (!recording) return failure(404);
  if (await getRecordingAccess(id, user) === "none") return failure(403, "Você não tem acesso a esta gravação.");
  if (recording.status !== "ready") return failure(404);
  return signedRedirect(recording.storagePath, recordingVideoUrlTtlSeconds(recording.durationSeconds));
}
