import type { Recording, RecordingAccess } from "../models/recording";

/**
 * Limites das gravações. Espelhados nos CHECKs de
 * `20270108_recordings.sql` e `20270109_recording_engagement.sql`.
 */
export const RECORDING_LIMITS = {
  /** 2 GB. Exige Supabase Pro e limite global de Storage ≥ 2 GB. */
  maxSizeBytes: 2 * 1024 * 1024 * 1024,
  mimeTypes: ["video/mp4"] as readonly string[],
  /** Pedaço do upload TUS (o Supabase exige 6 MB). */
  tusChunkSizeBytes: 6 * 1024 * 1024,
  titleMaxLength: 120,
  descriptionMaxLength: 5000,
  commentMaxLength: 2000,
  /** R$ 5,00. */
  minPriceCents: 500,
  /** R$ 5.000,00. */
  maxPriceCents: 500000,
} as const;

export const RECORDING_VIDEO_ACCEPT = "video/mp4";
export const RECORDING_COVER_ACCEPT = "image/png,image/jpeg,image/webp";

export function validateRecordingTitle(title: string): string | null {
  const trimmed = title.trim();
  if (!trimmed) return "Dê um título para a gravação.";
  if (trimmed.length > RECORDING_LIMITS.titleMaxLength) {
    return `O título pode ter até ${RECORDING_LIMITS.titleMaxLength} caracteres.`;
  }
  return null;
}

export function validateRecordingDescription(description: string): string | null {
  if (description.length > RECORDING_LIMITS.descriptionMaxLength) {
    return `A descrição pode ter até ${RECORDING_LIMITS.descriptionMaxLength} caracteres.`;
  }
  return null;
}

export function validateRecordingPrice(
  forSale: boolean,
  priceCents: number | null | undefined,
): string | null {
  if (!forSale) return null;
  if (priceCents == null || !Number.isInteger(priceCents)) {
    return "Informe o preço da gravação.";
  }
  if (priceCents < RECORDING_LIMITS.minPriceCents) {
    return "O preço mínimo é R$ 5,00.";
  }
  if (priceCents > RECORDING_LIMITS.maxPriceCents) {
    return "O preço máximo é R$ 5.000,00.";
  }
  return null;
}

export function validateRecordingFile(file: { size: number; type: string }): string | null {
  if (!RECORDING_LIMITS.mimeTypes.includes(file.type)) {
    return "Envie o vídeo em MP4.";
  }
  if (file.size > RECORDING_LIMITS.maxSizeBytes) {
    return "O vídeo pode ter até 2 GB.";
  }
  return null;
}

export function validateRecordingComment(body: string): string | null {
  const trimmed = body.trim();
  if (!trimmed) return "Escreva um comentário.";
  if (trimmed.length > RECORDING_LIMITS.commentMaxLength) {
    return `O comentário pode ter até ${RECORDING_LIMITS.commentMaxLength} caracteres.`;
  }
  return null;
}

export function validateRecordingStars(stars: number): string | null {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return "Escolha de 1 a 5 estrelas.";
  }
  return null;
}

export interface RecordingAccessInput {
  isOwner: boolean;
  /** Assinatura que dá acesso (`ativa` ou `inadimplente`, em carência) na área da gravação. */
  hasActiveMembership: boolean;
  /** `memberships.active_until`; indefinido = sem prazo. */
  membershipActiveUntil?: Date;
  /** Compra desta gravação com status `paid`. */
  hasPaidPurchase: boolean;
  now: Date;
}

/** Espelha `private.has_recording_access` para a UI e as rotas decidirem o que mostrar. */
export function resolveRecordingAccess(input: RecordingAccessInput): RecordingAccess {
  if (input.isOwner) return "owner";
  const membershipValid =
    input.hasActiveMembership &&
    (input.membershipActiveUntil === undefined ||
      input.membershipActiveUntil.getTime() > input.now.getTime());
  if (membershipValid) return "member";
  if (input.hasPaidPurchase) return "buyer";
  return "none";
}

export type BuyRecordingRefusal =
  | "owner"
  | "member"
  | "already_bought"
  | "not_available"
  | "not_for_sale";

export type BuyCheck = { ok: true } | { ok: false; reason: BuyRecordingRefusal };

/** Só quem é de fora compra; membro e dono assistem sem pagar. */
export function canBuyRecording(
  access: RecordingAccess,
  recording: Pick<Recording, "published" | "status" | "forSale" | "priceCents">,
): BuyCheck {
  if (access === "owner") return { ok: false, reason: "owner" };
  if (access === "member") return { ok: false, reason: "member" };
  if (access === "buyer") return { ok: false, reason: "already_bought" };
  if (!recording.published || recording.status !== "ready") {
    return { ok: false, reason: "not_available" };
  }
  if (!recording.forSale || recording.priceCents == null) {
    return { ok: false, reason: "not_for_sale" };
  }
  return { ok: true };
}

/** Mensagem de cada recusa, para a rota de checkout e a UI. */
export const BUY_RECORDING_REFUSAL_MESSAGES: Record<BuyRecordingRefusal, string> = {
  owner: "Você é o criador desta gravação.",
  member: "Você é membro: esta gravação já está liberada para você.",
  already_bought: "Você já comprou esta gravação.",
  not_available: "Esta gravação não está disponível.",
  not_for_sale: "Esta gravação é só para membros.",
};

/**
 * Descrição da cobrança Pix de uma gravação. Só ASCII: a AbacatePay recusa
 * travessão (U+2014) e outros caracteres tipográficos na `description`.
 */
export const RECORDING_CHARGE_DESCRIPTION = "Gravacao - Vippin";

/** A capa sai por signed URL curta: o `<img>` a lê uma vez. */
export const RECORDING_COVER_URL_TTL_SECONDS = 120;

/**
 * Validade da signed URL do vídeo. O `<video>` segue o redirect uma vez e
 * faz os range requests seguintes direto no Storage, então a URL precisa
 * durar a sessão inteira de quem assiste (pausas e saltos incluídos): no
 * mínimo 6 h, ou o dobro da duração mais 1 h para vídeos muito longos.
 */
export function recordingVideoUrlTtlSeconds(durationSeconds?: number | null): number {
  const minimum = 6 * 60 * 60;
  if (!durationSeconds || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return minimum;
  return Math.max(minimum, Math.ceil(durationSeconds * 2) + 60 * 60);
}

/**
 * Trocar o vídeo volta a gravação para `uploading`, e o banco só deixa
 * publicada uma gravação `ready`. Então a troca vale para tudo que não está
 * publicado; publicada, o criador despublica antes de trocar.
 */
export function canReplaceRecordingVideo(
  recording: Pick<Recording, "status" | "published">,
): boolean {
  return !recording.published;
}

/** Status de uma compra avulsa de gravação (`recording_purchases.status`). */
export type RecordingPurchaseStatus = "pending" | "paid" | "expired" | "refunded" | "disputed";

/** Situação do repasse ao criador (`recording_purchases.transfer_status`). */
export type RecordingTransferStatus = "pending" | "held" | "sent" | "refunded" | "failed";

export type RecordingPurchaseReversal = "refunded" | "disputed" | "lost";

/** Evento do webhook da AbacatePay que desfaz uma compra paga. */
export function recordingReversalFromEvent(event: string | undefined): RecordingPurchaseReversal | null {
  if (event === "checkout.refunded") return "refunded";
  if (event === "checkout.disputed") return "disputed";
  if (event === "checkout.lost") return "lost";
  return null;
}

/**
 * O que um estorno ou uma disputa faz numa compra de gravação: corta o
 * acesso (o acesso exige `status = 'paid'`) e para o repasse que ainda não
 * saiu. Disputa aberta segura o repasse; estorno e disputa perdida o cancelam.
 * `alertSentTransfer` avisa que o repasse já foi enviado e precisa ser cobrado
 * do criador à mão. Devolve `null` quando não há nada a mudar (repetido).
 */
export function planRecordingPurchaseReversal(
  purchase: { status: RecordingPurchaseStatus; transferStatus: RecordingTransferStatus },
  reversal: RecordingPurchaseReversal,
): { status: RecordingPurchaseStatus; transferStatus: RecordingTransferStatus; alertSentTransfer: boolean } | null {
  if (purchase.status !== "paid" && purchase.status !== "disputed") return null;
  const status = reversal === "disputed" ? "disputed" : "refunded";
  if (purchase.status === status) return null;
  const sent = purchase.transferStatus === "sent";
  const transferStatus: RecordingTransferStatus = sent || purchase.transferStatus === "refunded"
    ? purchase.transferStatus
    : reversal === "disputed" ? "held" : "refunded";
  return { status, transferStatus, alertSentTransfer: sent };
}

/**
 * Se a compra ainda precisa ser conferida na AbacatePay. Uma linha que
 * expirou do nosso lado (prazo passou) continua sendo conferida: o Pix pago
 * no último segundo chega depois pelo webhook e não pode se perder.
 */
export function shouldCheckRecordingCharge(
  purchase: { status: RecordingPurchaseStatus; abacateChargeId?: string | null },
): boolean {
  return !!purchase.abacateChargeId && (purchase.status === "pending" || purchase.status === "expired");
}

/** Venda avulsa a gravar no banco ao salvar o formulário, ou `null` para não mexer. */
export interface RecordingSaleChange {
  forSale: boolean;
  priceCents: number | null;
}

/**
 * Só mexe na venda quando os campos dela estão na tela (o criador tem os
 * dados para receber) e ele mudou algo. Sem os campos na tela, salvar outra
 * coisa (título, capa) nunca tira a gravação de venda.
 */
export function planRecordingSaleChange(input: {
  saleFieldsVisible: boolean;
  current: Pick<Recording, "forSale" | "priceCents"> | null;
  forSale: boolean;
  priceCents: number | null;
}): RecordingSaleChange | null {
  if (!input.saleFieldsVisible) return null;
  const priceCents = input.forSale ? input.priceCents : null;
  if (!input.current) return input.forSale ? { forSale: true, priceCents } : null;
  const changed = input.forSale !== input.current.forSale ||
    (input.forSale && priceCents !== (input.current.priceCents ?? null));
  return changed ? { forSale: input.forSale, priceCents } : null;
}

/**
 * Caminho de capa válido para a gravação, espelhando o CHECK de
 * `recordings.cover_path`: `{criador}/{gravação}/cover-{uuid}.{png|jpg|webp}`.
 */
export function isRecordingCoverPath(path: unknown, creatorId: string, recordingId: string): path is string {
  if (typeof path !== "string") return false;
  const prefix = `${creatorId}/${recordingId}/cover-`;
  return path.startsWith(prefix) && /^[a-f0-9-]+\.(png|jpg|webp)$/.test(path.slice(prefix.length));
}
