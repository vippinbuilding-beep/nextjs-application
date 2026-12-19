import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { MEMBER_AREAS_BUCKET } from "@/lib/supabase/storage";

const SIGNED_TTL_SECONDS = 60;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

/**
 * Only raster images are served, whatever the storage says: a second barrier
 * in case the bucket allow-list ever changes (SVG/HTML would run script).
 */
export function servedImageType(upstream: string | null, stored: string | null | undefined): string | null {
  const type = (upstream || stored || "image/jpeg").split(";")[0]!.trim().toLowerCase();
  return IMAGE_TYPES.has(type) ? type : null;
}
/** Safe to cache long: the URL is versioned by `?v=<path>`. */
const CACHE_SECONDS = 60 * 60 * 24 * 30;

/**
 * Streams the area cover, banner or logo (not sensitive: both show to visitors).
 * Proxies the bytes instead of redirecting because the Next image optimizer
 * does not follow redirects.
 */
export async function memberAreaImageResponse(areaId: string, kind: "cover" | "banner" | "logo") {
  const admin = createSupabaseAdminClient();
  const { data: area } = await admin
    .from("member_areas")
    .select("cover_path, cover_mime, banner_path, banner_mime, logo_path, logo_mime")
    .eq("id", areaId)
    .maybeSingle();
  const path = area?.[`${kind}_path`];
  const mime = area?.[`${kind}_mime`];
  if (!path) return new Response("Not found", { status: 404 });

  const { data: signed, error } = await admin.storage
    .from(MEMBER_AREAS_BUCKET)
    .createSignedUrl(path, SIGNED_TTL_SECONDS);
  if (error || !signed?.signedUrl) return new Response("Not found", { status: 404 });

  const upstream = await fetch(signed.signedUrl, { cache: "no-store" });
  if (!upstream.ok || !upstream.body) return new Response("Not found", { status: 404 });

  const type = servedImageType(upstream.headers.get("content-type"), mime);
  if (!type) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  headers.set("content-type", type);
  headers.set("x-content-type-options", "nosniff");
  const contentLength = upstream.headers.get("content-length");
  if (contentLength) headers.set("content-length", contentLength);
  headers.set(
    "cache-control",
    `public, max-age=${CACHE_SECONDS}, s-maxage=${CACHE_SECONDS}, stale-while-revalidate=86400`
  );
  return new Response(upstream.body, { status: 200, headers });
}
