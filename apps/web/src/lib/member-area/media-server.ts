import "server-only";

import type { MemberAreaMedia } from "@vippin/core/models/member-area";
import type { MemberAreaMediaRepository, StoredAreaMedia } from "@vippin/core/repositories/member-area-media-repository";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { MEMBER_AREA_MEDIA_BUCKET } from "@vippin/supabase/constants/buckets";
import { SupabaseMemberAreaMediaRepository } from "@vippin/supabase/infrastructure/supabase/supabase-member-area-media-repository";

export function mediaBucket() {
  return createSupabaseAdminClient().storage.from(MEMBER_AREA_MEDIA_BUCKET);
}

export function mediaError(error: string, status = 400) {
  return Response.json({ error }, { status });
}

interface OwnerContext {
  areaId: string;
  creatorId: string;
  repository: MemberAreaMediaRepository;
  items: StoredAreaMedia[];
}

export async function withMediaOwner(areaId: string, handler: (context: OwnerContext) => Promise<Response>) {
  try {
    const client = await createSupabaseServerClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) return mediaError("Entre na sua conta.", 401);
    const { data: area, error } = await client.from("member_areas").select("id")
      .eq("id", areaId).eq("creator_id", user.id).maybeSingle();
    if (error && error.code !== "22P02") throw error;
    if (!area) return mediaError("Área não encontrada.", 404);
    const repository = new SupabaseMemberAreaMediaRepository(client);
    const items = await repository.listByArea(area.id);
    return await handler({ areaId: area.id, creatorId: user.id, repository, items });
  } catch (error) {
    console.error("[member-area-media]", error);
    return mediaError("Não foi possível atualizar a galeria. Tente novamente.", 500);
  }
}

export async function signMedia(items: StoredAreaMedia[]): Promise<MemberAreaMedia[]> {
  const ready = items.filter(item => item.status === "ready");
  if (!ready.length) return [];
  const paths = ready.flatMap(item => item.posterPath ? [item.storagePath, item.posterPath] : [item.storagePath]);
  const { data, error } = await mediaBucket().createSignedUrls(paths, 600);
  if (error) throw error;
  const urls = new Map(data.map(file => [file.path, file.signedUrl]));
  return ready.flatMap(item => {
    const src = urls.get(item.storagePath);
    const posterSrc = item.posterPath ? urls.get(item.posterPath) ?? undefined : undefined;
    return src ? [{ id: item.id, kind: item.kind, src, posterSrc, alt: item.alt }] : [];
  });
}

export async function getMemberAreaMedia(areaId: string): Promise<MemberAreaMedia[]> {
  const repository = new SupabaseMemberAreaMediaRepository(await createSupabaseServerClient());
  return signMedia(await repository.listByArea(areaId, true));
}

export async function removeMediaFiles(item: StoredAreaMedia) {
  const paths = [item.storagePath];
  if (item.kind === "video") {
    for (const name of ["poster.jpg", "poster.png", "poster.webp"]) {
      paths.push(item.storagePath.replace("media.mp4", name));
    }
  }
  const { error } = await mediaBucket().remove(paths);
  if (error) throw error;
}
