import type { NextRequest } from "next/server";

import { MEMBER_EVENT_LIMITS } from "@vippin/core/domain/member-event";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { MEMBER_AREAS_BUCKET, sanitizeFileName } from "@/lib/supabase/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface UploadUrlBody {
  fileName?: unknown;
  contentType?: unknown;
  size?: unknown;
}

/**
 * URL de upload presigned para a capa do evento. Confere se quem chama é o
 * dono da área do evento e os limites da imagem; o browser sobe direto para
 * o Storage (bucket `member-areas`, pasta do criador) com o token de uso único.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const server = await createSupabaseServerClient();
  const {
    data: { user },
  } = await server.auth.getUser();
  if (!user) {
    return Response.json({ error: "Não autenticado." }, { status: 401 });
  }

  let body: UploadUrlBody;
  try {
    body = (await request.json()) as UploadUrlBody;
  } catch {
    return Response.json({ error: "Requisição inválida." }, { status: 400 });
  }

  const fileName = typeof body.fileName === "string" ? body.fileName : "";
  const contentType = typeof body.contentType === "string" ? body.contentType : "";
  const size = typeof body.size === "number" ? body.size : 0;

  if (!fileName) {
    return Response.json({ error: "Nome de arquivo ausente." }, { status: 400 });
  }
  if (contentType && !contentType.startsWith("image/")) {
    return Response.json({ error: "A capa precisa ser uma imagem." }, { status: 400 });
  }
  if (size <= 0 || size > MEMBER_EVENT_LIMITS.coverMaxBytes) {
    return Response.json({ error: "Imagem muito grande (máximo 5 MB)." }, { status: 400 });
  }

  // A RLS de `events` deixa o dono ler; confirmamos que é ele pela área.
  const { data: event } = await server
    .from("events")
    .select("id, area_id")
    .eq("id", id)
    .maybeSingle();
  if (!event) {
    return Response.json({ error: "Evento não encontrado." }, { status: 404 });
  }
  const { data: area } = await server
    .from("member_areas")
    .select("id, creator_id")
    .eq("id", event.area_id)
    .maybeSingle();
  if (!area || area.creator_id !== user.id) {
    return Response.json({ error: "Evento não encontrado." }, { status: 403 });
  }

  const path = `${user.id}/${area.id}/events/${id}/cover-${Date.now()}-${sanitizeFileName(fileName)}`;

  const admin = createSupabaseAdminClient();
  const { data: signed, error } = await admin.storage
    .from(MEMBER_AREAS_BUCKET)
    .createSignedUploadUrl(path, { upsert: true });

  if (error || !signed) {
    return Response.json(
      { error: error?.message ?? "Falha ao gerar URL de upload." },
      { status: 500 }
    );
  }

  return Response.json({ path, token: signed.token });
}
