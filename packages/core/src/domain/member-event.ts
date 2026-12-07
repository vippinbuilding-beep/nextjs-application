import type { MemberEvent, MemberEventPhase } from "../models/member-event";

/**
 * Limites e regras dos eventos da área de membros. Espelham as CHECK
 * constraints e triggers de `20261217_events.sql` (o banco é a garantia; aqui
 * é só UX) e a janela do link em `GET /api/member-events/[id]/meet`.
 */
export const MEMBER_EVENT_LIMITS = {
  titleMax: 120,
  descriptionMax: 5000,
  durationMin: 15,
  durationMax: 600,
  coverMaxBytes: 5 * 1024 * 1024,
  /** O link do Meet abre esta quantidade de minutos antes do início. */
  joinLeadMinutes: 15,
  /** E continua abrindo por esta folga depois do fim previsto. */
  joinGraceMinutes: 60,
} as const;

export const MEMBER_EVENT_DURATIONS = [30, 45, 60, 90, 120, 180, 240] as const;

export const MEMBER_EVENT_COVER_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

/** Mesmo padrão do CHECK `event_private_links_meet_url_format`. */
const MEET_URL_PATTERN = /^https:\/\/meet\.google\.com\/[A-Za-z0-9/_?=&.-]+$/;

const MINUTE = 60_000;

export function memberEventEndsAt(event: Pick<MemberEvent, "startsAt" | "durationMinutes">): Date {
  return new Date(event.startsAt.getTime() + event.durationMinutes * MINUTE);
}

export function memberEventJoinWindow(
  event: Pick<MemberEvent, "startsAt" | "durationMinutes">
): { opensAt: Date; closesAt: Date } {
  return {
    opensAt: new Date(event.startsAt.getTime() - MEMBER_EVENT_LIMITS.joinLeadMinutes * MINUTE),
    closesAt: new Date(
      memberEventEndsAt(event).getTime() + MEMBER_EVENT_LIMITS.joinGraceMinutes * MINUTE
    ),
  };
}

export function getMemberEventPhase(
  event: Pick<MemberEvent, "startsAt" | "durationMinutes" | "status">,
  now: Date = new Date()
): MemberEventPhase {
  if (event.status === "cancelled") return "cancelled";
  const time = now.getTime();
  if (time >= memberEventEndsAt(event).getTime()) return "ended";
  if (time >= event.startsAt.getTime()) return "live";
  if (time >= memberEventJoinWindow(event).opensAt.getTime()) return "open";
  return "upcoming";
}

/** O link pode sair agora? (mesma regra da rota, sem o acesso.) */
export function isMemberEventJoinOpen(
  event: Pick<MemberEvent, "startsAt" | "durationMinutes" | "status">,
  now: Date = new Date()
): boolean {
  if (event.status === "cancelled") return false;
  const { opensAt, closesAt } = memberEventJoinWindow(event);
  return now.getTime() >= opensAt.getTime() && now.getTime() <= closesAt.getTime();
}

export function normalizeMeetUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  // Quem cola "meet.google.com/abc-defg-hij" sem o https.
  return /^meet\.google\.com\//i.test(trimmed) ? `https://${trimmed}` : trimmed;
}

export function validateMeetUrl(url: string): string | null {
  if (!url) return null;
  if (url.length > 300 || !MEET_URL_PATTERN.test(url)) {
    return "Cole um link do Google Meet (https://meet.google.com/...).";
  }
  return null;
}

export function validateMemberEventTitle(title: string): string | null {
  const length = title.trim().length;
  if (length === 0) return "Dê um título ao evento.";
  if (length > MEMBER_EVENT_LIMITS.titleMax) {
    return `O título pode ter no máximo ${MEMBER_EVENT_LIMITS.titleMax} caracteres.`;
  }
  return null;
}

export function validateMemberEventDuration(minutes: number): string | null {
  if (
    !Number.isInteger(minutes) ||
    minutes < MEMBER_EVENT_LIMITS.durationMin ||
    minutes > MEMBER_EVENT_LIMITS.durationMax
  ) {
    return "A duração precisa ficar entre 15 minutos e 10 horas.";
  }
  return null;
}

/**
 * Base do slug a partir do título: minúsculas, sem acento, hífens.
 * "Live de Março!" → "live-de-marco". O repositório acrescenta `-2`, `-3`...
 * se já existir na área.
 */
export function memberEventSlugBase(title: string): string {
  const base = title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70)
    .replace(/-+$/g, "");
  return base || "evento";
}

/** Agenda da área (lista de eventos) no perfil do criador. */
export function memberAgendaPath(creatorSlug: string): string {
  return `/@${creatorSlug}/membros/agenda`;
}

export function memberEventPath(creatorSlug: string, eventSlug: string): string {
  return `${memberAgendaPath(creatorSlug)}/${eventSlug}`;
}

// ── Fuso de Brasília ──────────────────────────────────────────────────────
//
// O criador digita data e hora no horário de Brasília e o banco guarda UTC.
// O Brasil não tem horário de verão desde 2019, então o deslocamento é fixo
// (UTC-3). Se voltar a ter, troque isto por um cálculo com `Intl`.

const BRASILIA_OFFSET = "-03:00";
const BRASILIA_OFFSET_MS = -3 * 60 * MINUTE;

/** `{ date: "2026-12-10", time: "19:00" }` no horário de Brasília. */
export function toBrasiliaInput(date: Date): { date: string; time: string } {
  const shifted = new Date(date.getTime() + BRASILIA_OFFSET_MS).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}

/** Data e hora digitadas em Brasília → instante (UTC). Null se inválido. */
export function fromBrasiliaInput(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const parsed = new Date(`${date}T${time}:00${BRASILIA_OFFSET}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
