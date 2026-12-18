import { MEMBER_AREA_MEDIA_LIMITS } from "@vippin/core/domain/member-area-media";
import { removeMediaFiles, mediaError, withMediaOwner } from "@/lib/member-area/media-server";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; mediaId: string }> }) {
  const { id, mediaId } = await params;
  return withMediaOwner(id, async ({ areaId, repository, items }) => {
    const item = items.find(row => row.id === mediaId);
    if (!item) return mediaError("Item não encontrado.", 404);
    await removeMediaFiles(item);
    if (!await repository.remove(areaId, mediaId)) return mediaError("Item não encontrado.", 404);
    return Response.json({ ok: true });
  });
}

/** Troca o texto alternativo de uma mídia. Corpo: `{ alt }`. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; mediaId: string }> }) {
  const { id, mediaId } = await params;
  const body = (await request.json().catch(() => null)) as { alt?: unknown } | null;
  if (typeof body?.alt !== "string") return mediaError("Requisição inválida.");
  const alt = body.alt.trim();
  if (alt.length > MEMBER_AREA_MEDIA_LIMITS.altMax) {
    return mediaError(`O texto alternativo vai até ${MEMBER_AREA_MEDIA_LIMITS.altMax} caracteres.`);
  }
  return withMediaOwner(id, async ({ areaId, repository }) => {
    if (!await repository.updateAlt(areaId, mediaId, alt)) return mediaError("Item não encontrado.", 404);
    return Response.json({ ok: true });
  });
}
