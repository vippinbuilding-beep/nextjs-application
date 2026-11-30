import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { COMMUNITY_LIMITS } from "@vippin/core/domain/community";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { COMMUNITY_BUCKET, sanitizeFileName } from "@/lib/supabase/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

interface UploadUrlBody {
  channelId?: unknown;
  fileName?: unknown;
  contentType?: unknown;
  size?: unknown;
}

/**
 * Signed upload URL para uma imagem de post. Confere (com a sessão do usuário,
 * via RLS) que ele enxerga o canal; quem pode publicar é checado de novo pela
 * policy de insert do post. O caminho fica na pasta do autor dentro da área,
 * que o trigger do post exige.
 */
export async function POST(request: NextRequest) {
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

  const channelId = typeof body.channelId === "string" ? body.channelId : "";
  const fileName = typeof body.fileName === "string" ? body.fileName : "";
  const contentType = typeof body.contentType === "string" ? body.contentType : "";
  const size = typeof body.size === "number" ? body.size : 0;

  if (!channelId || !fileName) {
    return Response.json({ error: "Requisição inválida." }, { status: 400 });
  }
  if (!ALLOWED_TYPES.has(contentType)) {
    return Response.json(
      { error: "Envie uma imagem PNG, JPG, WebP ou GIF." },
      { status: 400 }
    );
  }
  if (size <= 0 || size > COMMUNITY_LIMITS.imageMaxBytes) {
    return Response.json({ error: "Imagem muito grande (máximo 10 MB)." }, { status: 400 });
  }

  // RLS: só devolve o canal para quem tem acesso a ele.
  const { data: channel } = await server
    .from("community_channels")
    .select("id, area_id")
    .eq("id", channelId)
    .maybeSingle();
  if (!channel) {
    return Response.json({ error: "Canal não encontrado." }, { status: 403 });
  }

  const path = `${channel.area_id}/${user.id}/${randomUUID()}-${sanitizeFileName(fileName)}`;

  const admin = createSupabaseAdminClient();
  const { data: signed, error } = await admin.storage
    .from(COMMUNITY_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !signed) {
    return Response.json(
      { error: error?.message ?? "Falha ao gerar URL de upload." },
      { status: 500 }
    );
  }

  return Response.json({ path, token: signed.token });
}
