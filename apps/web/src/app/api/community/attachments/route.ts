import type { NextRequest } from "next/server";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { COMMUNITY_BUCKET } from "@/lib/supabase/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIGNED_TTL_SECONDS = 60 * 10;
const PATH_PATTERN = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[^/]+$/i;

/**
 * Imagem de um post da comunidade. Só redireciona para a signed URL se o
 * usuário logado enxerga algum post com esse anexo (a RLS de
 * `community_posts` faz a checagem de acesso ao canal).
 */
export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path") ?? "";
  if (!PATH_PATTERN.test(path)) {
    return new Response("Not found", { status: 404 });
  }

  const server = await createSupabaseServerClient();
  const {
    data: { user },
  } = await server.auth.getUser();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const areaId = path.split("/")[0]!;
  const { data: post } = await server
    .from("community_posts")
    .select("id")
    .eq("area_id", areaId)
    .contains("attachments", JSON.stringify([{ path }]))
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();
  if (!post) return new Response("Not found", { status: 404 });

  const admin = createSupabaseAdminClient();
  const { data: signed, error } = await admin.storage
    .from(COMMUNITY_BUCKET)
    .createSignedUrl(path, SIGNED_TTL_SECONDS);
  if (error || !signed?.signedUrl) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(null, {
    status: 302,
    headers: {
      location: signed.signedUrl,
      // Curto e privado: o acesso pode acabar (membro removido).
      "cache-control": "private, max-age=300",
    },
  });
}
