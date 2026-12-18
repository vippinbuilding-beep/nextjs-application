import type { MemberAreaMedia } from "../models/member-area";

export interface MediaReservation {
  id: string;
  areaId: string;
  kind: MemberAreaMedia["kind"];
  storagePath: string;
  mime: string;
  sizeBytes: number;
}

export interface StoredAreaMedia extends MediaReservation {
  posterPath: string | null;
  alt: string;
  status: "uploading" | "ready";
  sortOrder: number;
  createdAt: Date;
}

export interface MemberAreaMediaRepository {
  listByArea(areaId: string, publicOnly?: boolean): Promise<StoredAreaMedia[]>;
  reserve(item: MediaReservation): Promise<boolean>;
  complete(areaId: string, id: string, alt: string, posterPath: string | null): Promise<boolean>;
  updateAlt(areaId: string, id: string, alt: string): Promise<boolean>;
  reorder(areaId: string, ids: string[]): Promise<boolean>;
  remove(areaId: string, id: string, uploadingOnly?: boolean): Promise<boolean>;
}
