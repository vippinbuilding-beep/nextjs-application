import type { NextRequest } from "next/server";

import { requireMemberEventAccess } from "@/lib/member-events/events-server";
import { canServePublicEventCover } from "@/lib/member-events/public-cover";
import { MemberAreaApiError, memberAreaErrorResponse } from "@/lib/member-area/members-server";
import { toMemberEvent, type MemberEventRow } from "@vippin/supabase/infrastructure/supabase/supabase-member-event-repository";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { MEMBER_AREAS_BUCKET } from "@/lib/supabase/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIGNED_TTL_SECONDS = 60;
/** Cache só no navegador (a URL é versionada por `?v=<coverPath>`). */
const CACHE_SECONDS = 60 * 60 * 24;

const EVENT_COLUMNS =
  "id, area_id, slug, title, description, starts_at, duration_minutes, cover_path, cover_mime, plan_ids, status, cancelled_at, created_at, updated_at";

/**
 * Sem acesso de membro: a capa é pública só enquanto o evento é futuro (ou em
 * andamento), agendado, de área ativa (inclui eventos restritos a planos: a
 * capa é vitrine). Qualquer outro caso é 404, sem revelar o motivo.
 */
async function loadPublicEvent(id: string): Promise<MemberEvent | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const admin = createSupabaseAdminClient();
  const { data: row, error } = await admin
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new MemberAreaApiError(error.message, 500);
  if (!row) return null;
  const event = toMemberEvent(row as MemberEventRow);

  const { data: area, error: areaError } = await admin
    .from("member_areas")
    .select("status")
    .eq("id", event.areaId)
    .maybeSingle();
  if (areaError) throw new MemberAreaApiError(areaError.message, 500);
  if (!area) return null;

  const ok = canServePublicEventCover(
    {
      status: event.status,
      startsAt: event.startsAt,
      durationMinutes: event.durationMinutes,
      areaStatus: area.status as string,
      hasCover: Boolean(event.coverPath),
    },
    new Date()
  );
  return ok ? event : null;
}

/**
 * Capa do evento: para quem tem acesso a ele, e, para os demais, só a de
 * evento futuro (apresentação pública). Repassa os bytes (o
 * otimizador do Next não segue redirect e não leva o cookie, então a página
 * usa `<Image unoptimized>`).
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    let event: MemberEvent | null;
    try {
      ({ event } = await requireMemberEventAccess(id));
    } catch (error) {
      const denied =
        error instanceof MemberAreaApiError &&
        (error.status === 401 || error.status === 403 || error.status === 404);
      if (!denied) throw error;
      event = await loadPublicEvent(id);
    }
    if (!event?.coverPath) return new Response("Not found", { status: 404 });

    const admin = createSupabaseAdminClient();
    const { data: signed, error } = await admin.storage
      .from(MEMBER_AREAS_BUCKET)
      .createSignedUrl(event.coverPath, SIGNED_TTL_SECONDS);
    if (error || !signed?.signedUrl) return new Response("Not found", { status: 404 });

    const upstream = await fetch(signed.signedUrl, { cache: "no-store" });
    if (!upstream.ok || !upstream.body) return new Response("Not found", { status: 404 });

    const headers = new Headers();
    headers.set(
      "content-type",
      upstream.headers.get("content-type") || event.coverMime || "image/jpeg"
    );
    const contentLength = upstream.headers.get("content-length");
    if (contentLength) headers.set("content-length", contentLength);
    headers.set("cache-control", `private, max-age=${CACHE_SECONDS}`);

    return new Response(upstream.body, { status: 200, headers });
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
