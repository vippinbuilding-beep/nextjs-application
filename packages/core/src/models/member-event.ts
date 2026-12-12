/**
 * Evento ao vivo da área de membros. Chama `MemberEvent` (e não `Event`) para
 * não colidir com o `Event` do DOM.
 */
export type MemberEventStatus = "scheduled" | "cancelled";

export interface MemberEvent {
  id: string;
  areaId: string;
  /** Único na área; vira `/@{criador}/membros/agenda/{slug}`. */
  slug: string;
  title: string;
  description?: string;
  startsAt: Date;
  durationMinutes: number;
  /** Caminho no bucket `member-areas` (`{criador}/{area}/events/{evento}/...`). */
  coverPath?: string;
  coverMime?: string;
  /** Planos com acesso. Indefinido = todos os membros. */
  planIds?: string[];
  status: MemberEventStatus;
  cancelledAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Momento do evento, calculado pelo horário:
 * - `upcoming`: ainda falta mais de 15 min;
 * - `open`: link liberado (15 min antes), ainda não começou;
 * - `live`: acontecendo;
 * - `ended`: acabou (inclui a folga em que o link ainda abre);
 * - `cancelled`.
 */
export type MemberEventPhase = "upcoming" | "open" | "live" | "ended" | "cancelled";

/** Resposta de `GET /api/member-events/[id]/meet`. */
export interface MemberEventMeetLink {
  /** Nulo fora da janela, sem acesso ou sem link cadastrado. */
  url: string | null;
  /** Quando o link abre para os membros (15 min antes). */
  opensAt: Date;
  /** Quando o link deixa de abrir (fim + folga). */
  closesAt: Date;
}
