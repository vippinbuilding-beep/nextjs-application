import type { NextRequest } from "next/server";

import { MEMBER_AREA_LIMITS } from "@vippin/core/domain/member-area";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { MEMBER_AREAS_BUCKET, sanitizeFileName } from "@/lib/supabase/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface UploadUrlBody {
  fileName?: unknown;
  contentType?: unknown;
  size?: unknown;
  /** "cover" (default) or "banner". */
  kind?: unknown;
}

/**
 * Presigned upload URL for the member area cover or banner (`kind`). Validates that the caller
 * owns the area and the image limits; the browser then uploads straight to
 * Storage with the single-use token.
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
  const kind = body.kind === "banner" || body.kind === "logo" ? body.kind : "cover";

  if (!fileName) {
    return Response.json({ error: "Nome de arquivo ausente." }, { status: 400 });
  }
  if (contentType && !contentType.startsWith("image/")) {
    return Response.json({ error: "A capa precisa ser uma imagem." }, { status: 400 });
  }
  if (size <= 0 || size > MEMBER_AREA_LIMITS.coverMaxBytes) {
    return Response.json({ error: "Imagem muito grande (máximo 5 MB)." }, { status: 400 });
  }

  const { data: area } = await server
    .from("member_areas")
    .select("id, creator_id")
    .eq("id", id)
    .maybeSingle();
  if (!area || area.creator_id !== user.id) {
    return Response.json({ error: "Área não encontrada." }, { status: 403 });
  }

  const path = `${user.id}/${id}/${kind}-${Date.now()}-${sanitizeFileName(fileName)}`;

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
