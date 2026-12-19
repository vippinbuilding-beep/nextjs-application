import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  MediaReservation, MemberAreaMediaRepository, StoredAreaMedia,
} from "@vippin/core/repositories/member-area-media-repository";

interface MediaRow {
  id: string;
  area_id: string;
  kind: StoredAreaMedia["kind"];
  storage_path: string;
  poster_path: string | null;
  mime: string;
  size_bytes: number;
  status: StoredAreaMedia["status"];
  alt: string;
  sort_order: number;
  created_at: string;
}

export function toStoredAreaMedia(row: MediaRow): StoredAreaMedia {
  return {
    id: row.id, areaId: row.area_id, kind: row.kind, storagePath: row.storage_path,
    posterPath: row.poster_path, mime: row.mime, sizeBytes: row.size_bytes,
    status: row.status, alt: row.alt, sortOrder: row.sort_order, createdAt: new Date(row.created_at),
  };
}

function toReservationRow(item: MediaReservation) {
  return {
    id: item.id, area_id: item.areaId, kind: item.kind, storage_path: item.storagePath,
    mime: item.mime, size_bytes: item.sizeBytes,
  };
}

export class SupabaseMemberAreaMediaRepository implements MemberAreaMediaRepository {
  constructor(private readonly client: SupabaseClient) {}

  async listByArea(areaId: string, publicOnly = false) {
    const query = this.client.from("member_area_media")
      .select("*, member_areas!inner(status)").eq("area_id", areaId);
    if (publicOnly) query.eq("status", "ready").eq("member_areas.status", "active");
    const { data } = await query.order("sort_order").order("created_at").throwOnError();
    return data.map(toStoredAreaMedia);
  }

  async reserve(item: MediaReservation) {
    const { error } = await this.client.from("member_area_media").insert(toReservationRow(item));
    if (error?.code === "23514") return false;
    if (error) throw error;
    return true;
  }

  async complete(areaId: string, id: string, alt: string, posterPath: string | null) {
    const { data } = await this.client.from("member_area_media")
      .update({ status: "ready", alt, poster_path: posterPath })
      .eq("area_id", areaId).eq("id", id).eq("status", "uploading")
      .select("id").maybeSingle().throwOnError();
    return !!data;
  }

  async updateAlt(areaId: string, id: string, alt: string) {
    const { data } = await this.client.from("member_area_media")
      .update({ alt })
      .eq("area_id", areaId).eq("id", id)
      .select("id").maybeSingle().throwOnError();
    return !!data;
  }

  async reorder(areaId: string, ids: string[]) {
    const { data } = await this.client.rpc("reorder_member_area_media", {
      p_area_id: areaId, p_ids: ids,
    }).throwOnError();
    return data === true;
  }

  async remove(areaId: string, id: string, uploadingOnly = false) {
    const query = this.client.from("member_area_media").delete().eq("area_id", areaId).eq("id", id);
    if (uploadingOnly) query.eq("status", "uploading");
    const { data } = await query.select("id").maybeSingle().throwOnError();
    return !!data;
  }
}
