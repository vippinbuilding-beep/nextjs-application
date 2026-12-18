import { isExpiredMediaUpload, validateMediaUpload } from "@vippin/core/domain/member-area-media";
import type { CreateMediaUploadRequest, CreateMediaUploadResponse } from "@/lib/member-area/media-contract";
import { mediaBucket, mediaError, removeMediaFiles, withMediaOwner } from "@/lib/member-area/media-server";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMediaOwner((await params).id, async ({ areaId, creatorId, repository, items }) => {
    const body: CreateMediaUploadRequest = await request.json().catch(() => null);
    if (!body) return mediaError("Requisição inválida.");
    const { kind, mime, sizeBytes } = body;
    let count = items.length;
    for (const item of items) {
      if (!isExpiredMediaUpload(item)) continue;
      // A concurrent completion must win over stale cleanup.
      if (await repository.remove(areaId, item.id, true)) {
        count--;
        await removeMediaFiles(item);
      }
    }
    const error = validateMediaUpload(kind, mime, sizeBytes, count);
    if (error) return mediaError(error);
    const mediaId = crypto.randomUUID();
    const extension = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
    const path = [creatorId, areaId, mediaId, "media." + extension].join("/");
    const reserved = await repository.reserve({ id: mediaId, areaId, kind, storagePath: path, mime, sizeBytes });
    if (!reserved) return mediaError("A galeria aceita até 10 itens.", 409);
    if (kind === "video") {
      return Response.json({
        mediaId, path, tusEndpoint: process.env.NEXT_PUBLIC_SUPABASE_URL + "/storage/v1/upload/resumable",
      } satisfies CreateMediaUploadResponse);
    }
    try {
      const { data, error } = await mediaBucket().createSignedUploadUrl(path);
      if (error) throw error;
      return Response.json({ mediaId, path, signedUploadToken: data.token } satisfies CreateMediaUploadResponse);
    } catch (error) {
      await repository.remove(areaId, mediaId);
      throw error;
    }
  });
}
