import type { NextRequest } from "next/server";

import { requireMemberEventAccess } from "@/lib/member-events/events-server";
import { memberAreaErrorResponse } from "@/lib/member-area/members-server";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { MEMBER_AREAS_BUCKET } from "@/lib/supabase/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIGNED_TTL_SECONDS = 60;
/** Cache só no navegador (a URL é versionada por `?v=<coverPath>`). */
const CACHE_SECONDS = 60 * 60 * 24;

/**
 * Capa do evento, só para quem tem acesso a ele. Repassa os bytes (o
 * otimizador do Next não segue redirect e não leva o cookie, então a página
 * usa `<Image unoptimized>`).
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const { event } = await requireMemberEventAccess(id);
    if (!event.coverPath) return new Response("Not found", { status: 404 });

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
