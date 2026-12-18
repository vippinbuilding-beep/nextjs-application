import type {
  PurchasedRecording,
  Recording,
  RecordingComment,
  RecordingProgress,
  RecordingRatingSummary,
} from "../models/recording";

export interface RecordingInput {
  title: string;
  description?: string | null;
  /** Evento de origem; null = gravação solta. */
  eventId?: string | null;
}

export interface RecordingSaleInput {
  forSale: boolean;
  /** Obrigatório com `forSale`; ignorado sem ele. */
  priceCents: number | null;
}

/**
 * Leituras e escritas que o browser faz com a anon key + RLS. Upload do
 * vídeo, mídia, publicação (avisa membros) e checkout passam pelas rotas
 * `/api/recordings/**` (ver `apps/web/src/lib/recordings/api-contract.ts`).
 */
export interface RecordingRepository {
  /** Painel do dono: todas da área (rascunhos incluídos), mais recentes primeiro. */
  listByArea(areaId: string): Promise<Recording[]>;
  /** Área do membro: só publicadas, mais recentes primeiro. */
  listPublishedByArea(areaId: string): Promise<Recording[]>;
  getById(recordingId: string): Promise<Recording | null>;
  getBySlug(areaId: string, slug: string): Promise<Recording | null>;
  /** Gravação publicada ligada a um evento (para o "Assistir vídeo" da agenda). */
  getPublishedByEvent(eventId: string): Promise<Recording | null>;

  /** Só o dono da área. Gera o slug a partir do título. Nasce rascunho, `uploading`. */
  create(areaId: string, data: RecordingInput): Promise<Recording>;
  update(recordingId: string, data: RecordingInput): Promise<Recording>;
  /** Liga/desliga a venda e muda o preço a qualquer momento. */
  updateSale(recordingId: string, data: RecordingSaleInput): Promise<Recording>;

  listComments(recordingId: string): Promise<RecordingComment[]>;
  addComment(recordingId: string, body: string): Promise<RecordingComment>;
  /** Autor apaga o próprio; dono da área apaga qualquer um. */
  deleteComment(commentId: string): Promise<void>;

  getRatingSummary(recordingId: string): Promise<RecordingRatingSummary>;
  /** Cria ou troca a nota de quem está logado (1–5). */
  rate(recordingId: string, stars: number): Promise<RecordingRatingSummary>;

  /** "Minhas compras": gravações pagas por quem está logado. */
  listMyPurchases(): Promise<PurchasedRecording[]>;

  /** Progress of the logged-in user in the area's videos (most recent first). */
  listMyProgress(areaId: string): Promise<RecordingProgress[]>;
  /**
   * Saves where the logged-in user is (upsert). Only for who can watch the
   * video; `completed` is computed by the database rule (90%+), never sent.
   */
  saveProgress(recordingId: string, positionSeconds: number, durationSeconds: number): Promise<void>;
}
