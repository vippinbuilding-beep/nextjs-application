/**
 * Contrato da galeria da área de membros (imagens e vídeos da página pública).
 * O Codex implementa as rotas e o `getMemberAreaMedia`; o agy só chama.
 * Mudança aqui passa pelo Claude (coordenador).
 */
import type { MemberAreaMedia } from "@vippin/core/models/member-area";

export { MEMBER_AREA_MEDIA_LIMITS } from "@vippin/core/domain/member-area-media";

/**
 * `POST /api/member-areas/[id]/media/upload-url` — só o dono.
 * Valida tipo, tamanho e o limite de itens; devolve a URL assinada de upload
 * (imagem: `uploadToSignedUrl`; vídeo: TUS, como nas gravações).
 */
export interface CreateMediaUploadRequest {
  kind: MemberAreaMedia["kind"];
  mime: string;
  sizeBytes: number;
}
export interface CreateMediaUploadResponse {
  mediaId: string;
  path: string;
  /** Imagem. */
  signedUploadToken?: string;
  /** Vídeo. */
  tusEndpoint?: string;
}

/** `POST /api/member-areas/[id]/media/[mediaId]/complete` — confirma o upload. Corpo: `{ alt, posterPath? }`. */
export interface CompleteMediaUploadRequest {
  alt: string;
  /** Quadro do vídeo enviado pelo navegador como imagem (opcional). */
  posterPath?: string;
}

/** `PATCH /api/member-areas/[id]/media/order` — corpo `{ ids }` na ordem nova. */
export interface ReorderMediaRequest {
  ids: string[];
}

/** `DELETE /api/member-areas/[id]/media/[mediaId]` — apaga o registro e o arquivo. */

/** `PATCH /api/member-areas/[id]/media/[mediaId]` — corpo `{ alt }`, troca o texto alternativo. */

/** `GET /api/member-areas/[id]/media` — `ListMediaResponse` com todos os itens prontos (painel). */

/** Bucket dos arquivos: `MEMBER_AREA_MEDIA_BUCKET` (`@vippin/supabase/constants/buckets`). */

/** Lista para o painel e para a página pública (URLs já assinadas). */
export interface ListMediaResponse {
  items: MemberAreaMedia[];
}
