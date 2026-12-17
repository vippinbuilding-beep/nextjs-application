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
  /** Assinatura com status `ativa` na área da gravação. */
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
