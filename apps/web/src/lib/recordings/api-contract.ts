/**
 * Contrato das rotas `/api/recordings/**`. O backend (Route Handlers) e as
 * telas usam só estes tipos; mudar aqui é mudar o acordo entre as duas
 * frentes.
 *
 * Erros: toda rota responde `{ error: string }` (texto pt-BR pronto para a
 * tela) com 400 (entrada inválida ou recusa de regra), 401 (sem sessão),
 * 403 (sem permissão) ou 404 (não existe ou não está visível).
 *
 * Criar, editar texto, venda/preço, comentários e avaliação vão pelo
 * `recordingRepository` (anon key + RLS), não por rota.
 */
import type { RecordingStatus } from "@vippin/core/models/recording";
import type { RecordingPurchaseStatus } from "@vippin/core/domain/recording";

export interface ApiError {
  error: string;
}

/** `POST /api/recordings/[id]/upload` — só o dono. Prepara o upload TUS do MP4. */
export interface RecordingUploadRequest {
  fileName: string;
  sizeBytes: number;
  mimeType: string;
}
export interface RecordingUploadResponse {
  /** `${NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable` */
  tusEndpoint: string;
  bucket: string;
  /** `{criador}/{gravação}/video.mp4`; o TUS sobe com a sessão do dono. */
  objectPath: string;
  chunkSizeBytes: number;
}

/** `POST /api/recordings/[id]/complete` — só o dono. Confere o objeto e marca `ready`. */
export interface RecordingCompleteRequest {
  /** Lido do `<video>` no navegador; o servidor aceita nulo. */
  durationSeconds: number | null;
}
export interface RecordingCompleteResponse {
  status: RecordingStatus;
}

/** `POST /api/recordings/[id]/publish` — só o dono, com `status = ready`. Avisa os membros. */
export interface RecordingPublishRequest {
  published: boolean;
}
export interface RecordingPublishResponse {
  published: boolean;
  publishedAt: string | null;
}

/**
 * `POST /api/recordings/[id]/cover` — só o dono. URL assinada para subir a
 * capa; a gravação só passa a apontar para ela no `PATCH` de confirmação.
 */
export interface RecordingCoverUploadRequest {
  fileName: string;
  sizeBytes: number;
  mimeType: string;
}
export interface RecordingCoverUploadResponse {
  signedUrl: string;
  token: string;
  objectPath: string;
}

/**
 * `PATCH /api/recordings/[id]/cover` — só o dono, depois do upload. Confere
 * que o arquivo existe, grava `cover_path` e apaga a capa anterior.
 */
export interface RecordingCoverConfirmRequest {
  objectPath: string;
}

/**
 * `GET /api/recordings/[id]/cover` — público para gravação publicada; 302
 * para signed URL curta.
 * `GET /api/recordings/[id]/media` — 401 sem sessão, 403 sem acesso; 302 para
 * signed URL que dura a sessão de quem assiste (`recordingVideoUrlTtlSeconds`)
 * com `Cache-Control: private, no-store`.
 */
export const recordingCoverPath = (id: string) => `/api/recordings/${id}/cover`;
export const recordingMediaPath = (id: string) => `/api/recordings/${id}/media`;

/** `POST /api/recordings/[id]/checkout` — sessão obrigatória; corpo vazio. */
export interface RecordingCheckoutResponse {
  purchaseId: string;
  amountCents: number;
  brCode: string;
  brCodeBase64: string;
  expiresAt: string | null;
}

/** `GET /api/recordings/purchases/[purchaseId]/status` — só o comprador. Polling do Pix. */
export interface RecordingPurchaseStatusResponse {
  status: RecordingPurchaseStatus;
}
