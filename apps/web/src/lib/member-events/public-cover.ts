import type { MemberEventStatus } from "@vippin/core/models/member-event";

/**
 * Capa pública (visitante ou não membro): só de evento agendado que ainda não
 * terminou, em área ativa e com capa. Mesmo critério dos eventos da
 * apresentação (`get_member_area_preview`).
 */
export function canServePublicEventCover(
  input: {
    status: MemberEventStatus;
    startsAt: Date;
    durationMinutes: number;
    areaStatus: string;
    hasCover: boolean;
  },
  now: Date
): boolean {
  if (!input.hasCover) return false;
  if (input.status !== "scheduled") return false;
  if (input.areaStatus !== "active") return false;
  const endsAt = input.startsAt.getTime() + input.durationMinutes * 60_000;
  return Number.isFinite(endsAt) && endsAt > now.getTime();
}
