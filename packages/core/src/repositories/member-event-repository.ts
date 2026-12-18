import type { MemberEvent, MemberEventMeetLink } from "../models/member-event";

export interface MemberEventInput {
  title: string;
  description?: string | null;
  startsAt: Date;
  durationMinutes: number;
  /** Null = todos os membros. */
  planIds: string[] | null;
  /** Link do Google Meet. Null/vazio apaga o link. */
  meetUrl: string | null;
}

export interface MemberEventRepository {
  /** Eventos que ainda não acabaram (inclui cancelados), do mais próximo. */
  listUpcoming(areaId: string): Promise<MemberEvent[]>;
  /** Eventos que já acabaram, do mais recente. */
  listPast(areaId: string, limit?: number): Promise<MemberEvent[]>;
  /** Events starting in [from, to) (cancelled included, shown crossed out), for the agenda calendar. */
  listInRange(areaId: string, from: Date, to: Date): Promise<MemberEvent[]>;
  getById(eventId: string): Promise<MemberEvent | null>;
  getBySlug(areaId: string, slug: string): Promise<MemberEvent | null>;

  /** Só o dono da área. Gera o slug a partir do título. */
  create(areaId: string, data: MemberEventInput): Promise<MemberEvent>;
  update(eventId: string, data: MemberEventInput): Promise<MemberEvent>;
  /** Cancela (não volta) e avisa os membros. */
  cancel(eventId: string): Promise<void>;
  /** Sobe a capa (upload presigned) e grava o caminho no evento. */
  uploadCover(eventId: string, file: File): Promise<MemberEvent>;
  removeCover(eventId: string): Promise<void>;

  /** Link cadastrado, para o formulário do dono (a RLS só libera para ele). */
  getMeetUrlForOwner(eventId: string): Promise<string | null>;
  /** Link para entrar: só sai para quem tem acesso e dentro da janela. */
  getMeetLink(eventId: string): Promise<MemberEventMeetLink>;
}
