/**
 * Gravação da área de membros. Pode vir de um evento ao vivo (`eventId`) ou
 * ser solta (aula gravada no OBS, por exemplo). O vídeo fica no bucket
 * privado `recordings` e só sai por signed URL curta em
 * `/api/recordings/[id]/media`.
 */
export type RecordingStatus = "uploading" | "ready" | "failed";

/**
 * Quem está olhando a gravação. A ordem é a de prioridade:
 * dono > membro ativo da área > comprador da gravação > ninguém.
 */
export type RecordingAccess = "owner" | "member" | "buyer" | "none";

export interface Recording {
  id: string;
  areaId: string;
  creatorId: string;
  /** Evento de origem. Indefinido = gravação solta. */
  eventId?: string;
  /** Único na área; vira `/@{criador}/videos/{slug}`. */
  slug: string;
  title: string;
  description?: string;
  /** Caminho da capa no bucket `recordings`. */
  coverPath?: string;
  /** Caminho do MP4 no bucket `recordings` (`{criador}/{gravação}/video.mp4`). */
  storagePath?: string;
  sizeBytes?: number;
  durationSeconds?: number;
  status: RecordingStatus;
  /** Rascunho até o criador publicar; só publica com `status = "ready"`. */
  published: boolean;
  publishedAt?: Date;
  /** À venda para quem não é membro. Desligar não tira o acesso de quem comprou. */
  forSale: boolean;
  /** Obrigatório com `forSale`. Vale para cobranças novas. */
  priceCents?: number;
  /** Média das avaliações (1–5), indefinida sem avaliações. */
  ratingAverage?: number;
  ratingCount: number;
  commentCount: number;
  createdAt: Date;
  updatedAt: Date;
}

/** O que a página pública mostra para quem não tem acesso (sem caminho do vídeo). */
export interface PublicRecording {
  id: string;
  slug: string;
  title: string;
  description?: string;
  hasCover: boolean;
  durationSeconds?: number;
  forSale: boolean;
  priceCents?: number;
  ratingAverage?: number;
  ratingCount: number;
  creatorId: string;
  creatorName: string;
  creatorSlug: string;
}

/** Where the logged-in viewer stopped in a video ("Continuar assistindo"). */
export interface RecordingProgress {
  recordingId: string;
  positionSeconds: number;
  /** Video length when the progress was saved (the player knows it). */
  durationSeconds?: number;
  /** Watched to the end (90%+); stays true even if they rewatch from the start. */
  completed: boolean;
  updatedAt: Date;
}

export interface RecordingComment {
  id: string;
  recordingId: string;
  userId: string;
  authorName: string;
  authorAvatarUrl?: string;
  body: string;
  createdAt: Date;
}

export interface RecordingRatingSummary {
  average?: number;
  count: number;
  /** Nota de quem está olhando; indefinida se ainda não avaliou. */
  mine?: number;
}

export type RecordingPurchaseStatus = "pending" | "paid" | "expired" | "refunded";

export interface RecordingPurchase {
  id: string;
  recordingId: string;
  creatorId: string;
  buyerId: string;
  /** Valor cobrado no Pix (o preço da gravação quando o QR foi gerado). */
  amountCents: number;
  platformFeeCents: number;
  creatorAmountCents: number;
  status: RecordingPurchaseStatus;
  paidAt?: Date;
  createdAt: Date;
}

/** Item de "Minhas compras". */
export interface PurchasedRecording {
  purchaseId: string;
  recordingId: string;
  recordingSlug: string;
  title: string;
  hasCover: boolean;
  creatorName: string;
  creatorSlug: string;
  paidAt: Date;
}
