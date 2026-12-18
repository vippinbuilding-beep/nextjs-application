import type { ReorderMediaRequest } from "@/lib/member-area/media-contract";
import { mediaError, withMediaOwner } from "@/lib/member-area/media-server";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMediaOwner((await params).id, async ({ areaId, repository, items }) => {
    const body: ReorderMediaRequest = await request.json().catch(() => null);
    const ready = new Set(items.filter(item => item.status === "ready").map(item => item.id));
    if (!Array.isArray(body?.ids) || body.ids.length !== ready.size || !body.ids.every(id => ready.delete(id))) {
      return mediaError("Informe todos os itens da galeria, sem repetir.");
    }
    if (!await repository.reorder(areaId, body.ids)) return mediaError("A galeria mudou. Atualize a página.", 409);
    return Response.json({ ok: true });
  });
}
