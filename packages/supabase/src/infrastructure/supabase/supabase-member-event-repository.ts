import { supabase } from "../../client/client";
import { MEMBER_AREAS_BUCKET } from "../../constants/buckets";
import { memberEventEndsAt, memberEventSlugBase } from "@vippin/core/domain/member-event";
import type {
  MemberEvent,
  MemberEventMeetLink,
  MemberEventStatus,
} from "@vippin/core/models/member-event";
import type {
  MemberEventInput,
  MemberEventRepository,
} from "@vippin/core/repositories/member-event-repository";

const EVENTS = "events";
const LINKS = "event_private_links";

/** Sem `reminder_*`: o browser não precisa (e não escreve) essas colunas. */
const EVENT_COLUMNS =
  "id, area_id, slug, title, description, starts_at, duration_minutes, cover_path, cover_mime, plan_ids, status, cancelled_at, created_at, updated_at";

/** Maior duração possível: eventos que começaram até 10 h atrás ainda podem estar rolando. */
const MAX_DURATION_MS = 600 * 60_000;

type MemberEventRow = {
  id: string;
  area_id: string;
  slug: string;
  title: string;
  description: string | null;
  starts_at: string;
  duration_minutes: number;
  cover_path: string | null;
  cover_mime: string | null;
  plan_ids: string[] | null;
  status: string;
  cancelled_at: string | null;
  created_at: string | null;
  updated_at: string | null;
};

function mapWriteError(error: { code?: string; message: string }): Error {
  if (error.message.includes("events_cancelled_final")) {
    return new Error("Evento cancelado não volta. Crie um novo.");
  }
  if (error.code === "23514") {
    if (error.message.includes("events_title")) {
      return new Error("O título precisa ter entre 1 e 120 caracteres.");
    }
    if (error.message.includes("events_duration")) {
      return new Error("A duração precisa ficar entre 15 minutos e 10 horas.");
    }
    if (error.message.includes("meet_url")) {
      return new Error("Cole um link do Google Meet (https://meet.google.com/...).");
    }
    return new Error("Algum campo passou do limite. Confira e tente de novo.");
  }
  if (error.code === "42501") {
    return new Error("Você não tem permissão para alterar este evento.");
  }
  return new Error(error.message);
}

async function readApiError(response: Response, fallback: string): Promise<Error> {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return new Error(body?.error ?? fallback);
}

function emptyToNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function toRowFields(data: MemberEventInput) {
  return {
    title: data.title.trim(),
    description: emptyToNull(data.description),
    starts_at: data.startsAt.toISOString(),
    duration_minutes: data.durationMinutes,
    plan_ids: data.planIds && data.planIds.length > 0 ? data.planIds : null,
  };
}

export class SupabaseMemberEventRepository implements MemberEventRepository {
  async listUpcoming(areaId: string): Promise<MemberEvent[]> {
    const now = Date.now();
    const { data, error } = await supabase
      .from(EVENTS)
      .select(EVENT_COLUMNS)
      .eq("area_id", areaId)
      .gt("starts_at", new Date(now - MAX_DURATION_MS).toISOString())
      .order("starts_at", { ascending: true })
      .limit(100);
    if (error) throw new Error(error.message);
    return (data as MemberEventRow[])
      .map(toMemberEvent)
      .filter((event) => memberEventEndsAt(event).getTime() > now);
  }

  async listInRange(areaId: string, from: Date, to: Date): Promise<MemberEvent[]> {
    const { data, error } = await supabase
      .from(EVENTS)
      .select(EVENT_COLUMNS)
      .eq("area_id", areaId)
      // Cancelled events stay, crossed out, as in the list view.
      .gte("starts_at", from.toISOString())
      .lt("starts_at", to.toISOString())
      .order("starts_at", { ascending: true });
    if (error) throw new Error("Não foi possível carregar a agenda.");
    return (data as MemberEventRow[]).map(toMemberEvent);
  }

  async listPast(areaId: string, limit = 50): Promise<MemberEvent[]> {
    const now = Date.now();
    const { data, error } = await supabase
      .from(EVENTS)
      .select(EVENT_COLUMNS)
      .eq("area_id", areaId)
      .lt("starts_at", new Date(now).toISOString())
      .order("starts_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data as MemberEventRow[])
      .map(toMemberEvent)
      .filter((event) => memberEventEndsAt(event).getTime() <= now);
  }

  async getById(eventId: string): Promise<MemberEvent | null> {
    const { data, error } = await supabase
      .from(EVENTS)
      .select(EVENT_COLUMNS)
      .eq("id", eventId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toMemberEvent(data as MemberEventRow) : null;
  }

  async getBySlug(areaId: string, slug: string): Promise<MemberEvent | null> {
    const { data, error } = await supabase
      .from(EVENTS)
      .select(EVENT_COLUMNS)
      .eq("area_id", areaId)
      .eq("slug", slug)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toMemberEvent(data as MemberEventRow) : null;
  }

  async create(areaId: string, data: MemberEventInput): Promise<MemberEvent> {
    const base = memberEventSlugBase(data.title);
    // Duas tentativas: a segunda cobre a corrida com outro evento salvo junto
    // (o índice único `(area_id, slug)` é a guarda final).
    for (let attempt = 0; attempt < 2; attempt++) {
      const slug = await this.nextFreeSlug(areaId, base, attempt > 0);
      const { data: row, error } = await supabase
        .from(EVENTS)
        .insert({ area_id: areaId, slug, ...toRowFields(data) })
        .select(EVENT_COLUMNS)
        .single();
      if (error) {
        if (error.code === "23505" && attempt === 0) continue;
        throw mapWriteError(error);
      }
      const event = toMemberEvent(row as MemberEventRow);
      await this.saveMeetUrl(event.id, data.meetUrl);
      return event;
    }
    throw new Error("Não foi possível criar o evento. Tente de novo.");
  }

  async update(eventId: string, data: MemberEventInput): Promise<MemberEvent> {
    const { data: row, error } = await supabase
      .from(EVENTS)
      .update(toRowFields(data))
      .eq("id", eventId)
      .select(EVENT_COLUMNS)
      .single();
    if (error) throw mapWriteError(error);
    await this.saveMeetUrl(eventId, data.meetUrl);
    return toMemberEvent(row as MemberEventRow);
  }

  async cancel(eventId: string): Promise<void> {
    const { error } = await supabase
      .from(EVENTS)
      .update({ status: "cancelled" satisfies MemberEventStatus })
      .eq("id", eventId);
    if (error) throw mapWriteError(error);
  }

  async uploadCover(eventId: string, file: File): Promise<MemberEvent> {
    const response = await fetch(`/api/member-events/${eventId}/upload-url`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        contentType: file.type || undefined,
        size: file.size,
      }),
    });
    if (!response.ok) {
      throw await readApiError(response, "Falha ao preparar o envio da capa.");
    }

    const { path, token } = (await response.json()) as { path: string; token: string };
    const mime = file.type || "image/jpeg";

    const { error: uploadError } = await supabase.storage
      .from(MEMBER_AREAS_BUCKET)
      .uploadToSignedUrl(path, token, file, { contentType: mime });
    if (uploadError) throw new Error(uploadError.message);

    const { data, error } = await supabase
      .from(EVENTS)
      .update({ cover_path: path, cover_mime: mime })
      .eq("id", eventId)
      .select(EVENT_COLUMNS)
      .single();
    if (error) throw mapWriteError(error);
    return toMemberEvent(data as MemberEventRow);
  }

  async removeCover(eventId: string): Promise<void> {
    const { error } = await supabase
      .from(EVENTS)
      .update({ cover_path: null, cover_mime: null })
      .eq("id", eventId);
    if (error) throw mapWriteError(error);
  }

  async getMeetUrlForOwner(eventId: string): Promise<string | null> {
    const { data, error } = await supabase
      .from(LINKS)
      .select("meet_url")
      .eq("event_id", eventId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data?.meet_url as string | undefined) ?? null;
  }

  async getMeetLink(eventId: string): Promise<MemberEventMeetLink> {
    const response = await fetch(`/api/member-events/${eventId}/meet`, { cache: "no-store" });
    if (!response.ok) {
      throw await readApiError(response, "Não foi possível buscar o link da chamada.");
    }
    const body = (await response.json()) as { url: string | null; opensAt: string; closesAt: string };
    return {
      url: body.url,
      opensAt: new Date(body.opensAt),
      closesAt: new Date(body.closesAt),
    };
  }

  private async saveMeetUrl(eventId: string, meetUrl: string | null): Promise<void> {
    const url = emptyToNull(meetUrl);
    const { error } = url
      ? await supabase
          .from(LINKS)
          .upsert({ event_id: eventId, meet_url: url }, { onConflict: "event_id" })
      : await supabase.from(LINKS).delete().eq("event_id", eventId);
    if (error) throw mapWriteError(error);
  }

  /** `base`, `base-2`, `base-3`... o primeiro que não existe na área. */
  private async nextFreeSlug(areaId: string, base: string, random: boolean): Promise<string> {
    if (random) return `${base}-${Math.random().toString(36).slice(2, 7)}`;

    const { data, error } = await supabase
      .from(EVENTS)
      .select("slug")
      .eq("area_id", areaId)
      .like("slug", `${base}%`);
    if (error) throw new Error(error.message);

    const taken = new Set((data as { slug: string }[]).map((row) => row.slug));
    if (!taken.has(base)) return base;
    for (let n = 2; n < 1000; n++) {
      const candidate = `${base}-${n}`;
      if (!taken.has(candidate)) return candidate;
    }
    return `${base}-${Date.now().toString(36)}`;
  }
}

export function toMemberEvent(row: MemberEventRow): MemberEvent {
  return {
    id: row.id,
    areaId: row.area_id,
    slug: row.slug,
    title: row.title,
    description: row.description ?? undefined,
    startsAt: new Date(row.starts_at),
    durationMinutes: row.duration_minutes,
    coverPath: row.cover_path ?? undefined,
    coverMime: row.cover_mime ?? undefined,
    planIds: row.plan_ids && row.plan_ids.length > 0 ? row.plan_ids : undefined,
    status: row.status as MemberEventStatus,
    cancelledAt: row.cancelled_at ? new Date(row.cancelled_at) : undefined,
    createdAt: row.created_at ? new Date(row.created_at) : new Date(),
    updatedAt: row.updated_at ? new Date(row.updated_at) : new Date(),
  };
}

export type { MemberEventRow };
