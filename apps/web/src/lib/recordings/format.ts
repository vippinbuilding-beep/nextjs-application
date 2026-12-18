import { supabase } from "@vippin/supabase/client/client";
import { RECORDINGS_BUCKET } from "@vippin/supabase/constants/buckets";
import type { RecordingStatus } from "@vippin/core/models/recording";

import type {
  ApiError,
  RecordingCoverConfirmRequest,
  RecordingCoverUploadRequest,
  RecordingCoverUploadResponse,
} from "@/lib/recordings/api-contract";

export const RECORDING_STATUS_LABELS: Record<RecordingStatus, string> = {
  uploading: "Enviando",
  ready: "Pronta",
  failed: "Falhou",
};

/** Public storefront path for a recording: `/@{creator}/gravacoes/{slug}`. */
export function recordingPublicPath(creatorSlug: string, recordingSlug: string): string {
  const cleanCreator = creatorSlug.replace(/^@/, "");
  return `/@${cleanCreator}/gravacoes/${recordingSlug}`;
}

/** Member area path for a recording: `/@{creator}/membros/gravacoes/{slug}`. */
export function memberRecordingPath(creatorSlug: string, recordingSlug: string): string {
  const cleanCreator = creatorSlug.replace(/^@/, "");
  return `/@${cleanCreator}/membros/gravacoes/${recordingSlug}`;
}

/** Member area recordings list path: `/@{creator}/membros/gravacoes`. */
export function memberRecordingsListPath(creatorSlug: string): string {
  const cleanCreator = creatorSlug.replace(/^@/, "");
  return `/@${cleanCreator}/membros/gravacoes`;
}

/** Formats duration in seconds as `1h 12min` or `12 min` or `< 1 min`. */
export function formatRecordingDuration(seconds: number | null | undefined): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return null;
  const totalMinutes = Math.floor(seconds / 60);
  if (totalMinutes < 1) return "Menos de 1 min";
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}min`;
}

/** Formats bytes as human-readable size (MB / GB) in pt-BR. */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2).replace(".", ",")} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/** Formats a rating average in pt-BR, e.g. `4,8`. */
export function formatRatingAverage(average: number): string {
  return average.toFixed(1).replace(".", ",");
}

/** Reads an error message from an API JSON response, falling back to `fallback`. */
export async function readRecordingApiError(
  response: Response,
  fallback: string
): Promise<string> {
  const body = (await response.json().catch(() => null)) as ApiError | null;
  return body?.error ?? fallback;
}

/** Uploads a recording cover image via presigned URL. */
export async function uploadRecordingCover(recordingId: string, file: File): Promise<string> {
  const mime = file.type || "image/jpeg";
  const payload: RecordingCoverUploadRequest = {
    fileName: file.name,
    sizeBytes: file.size,
    mimeType: mime,
  };

  const response = await fetch(`/api/recordings/${recordingId}/cover`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await readRecordingApiError(response, "Falha ao preparar o envio da capa."));
  }

  const { objectPath, token } = (await response.json()) as RecordingCoverUploadResponse;

  const { error: uploadError } = await supabase.storage
    .from(RECORDINGS_BUCKET)
    .uploadToSignedUrl(objectPath, token, file, { contentType: mime });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  // Só agora a gravação passa a apontar para a capa nova.
  const confirm = await fetch(`/api/recordings/${recordingId}/cover`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ objectPath } satisfies RecordingCoverConfirmRequest),
  });
  if (!confirm.ok) {
    throw new Error(await readRecordingApiError(confirm, "Falha ao salvar a capa."));
  }

  return objectPath;
}
