import "server-only";

import { MEMBERSHIP_ACCESS_STATUSES } from "@vippin/core/domain/member-area";
import { RECORDING_COVER_URL_TTL_SECONDS, resolveRecordingAccess } from "@vippin/core/domain/recording";
import type { Recording, RecordingAccess, PublicRecording } from "@vippin/core/models/recording";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { RECORDINGS_BUCKET } from "@vippin/supabase/constants/buckets";
import { SupabaseRecordingRepository } from "@vippin/supabase/infrastructure/supabase/supabase-recording-repository";

export type RecordingContext = { params: Promise<{ id: string }> };

export function failure(status: number, error = "Gravação não encontrada.") {
  return Response.json({ error }, { status });
}

export async function currentUserId() {
  const server = await createSupabaseServerClient();
  return (await server.auth.getUser()).data.user?.id ?? null;
}

export async function readRecording(id: string) {
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return null;
  return new SupabaseRecordingRepository(createSupabaseAdminClient()).getById(id);
}

export async function requireOwner(context: RecordingContext) {
  const userId = await currentUserId();
  if (!userId) return failure(401, "Entre na sua conta.");
  const recording = await readRecording((await context.params).id);
  if (!recording) return failure(404);
  if (recording.creatorId !== userId) return failure(403, "Apenas o criador pode editar a gravação.");
  return recording;
}

export async function getRecordingAccess(recordingId: string, userId: string | null): Promise<RecordingAccess> {
  if (!userId) return "none";
  const recording = await readRecording(recordingId);
  if (!recording) return "none";
  if (recording.creatorId === userId) return "owner";
  if (!recording.published || recording.status !== "ready") return "none";
  const db = createSupabaseAdminClient();
  const [{ data: membership }, { data: purchase }] = await Promise.all([
    db.from("memberships").select("active_until,member_areas!inner(status)")
      .eq("area_id", recording.areaId).eq("user_id", userId)
      // Em carência (`inadimplente`) o membro segue com acesso, como em `private.has_membership_access`.
      .in("status", [...MEMBERSHIP_ACCESS_STATUSES])
      .eq("member_areas.status", "active").maybeSingle().throwOnError(),
    db.from("recording_purchases").select("id").eq("recording_id", recordingId)
      .eq("buyer_id", userId).eq("status", "paid").maybeSingle().throwOnError(),
  ]);
  return resolveRecordingAccess({
    isOwner: false, hasActiveMembership: !!membership,
    membershipActiveUntil: membership?.active_until ? new Date(membership.active_until) : undefined,
    hasPaidPurchase: !!purchase, now: new Date(),
  });
}

export async function getRecordingForViewer(creatorSlug: string, recordingSlug: string): Promise<{
  recording: Recording | null; publicRecording: PublicRecording; access: RecordingAccess;
} | null> {
  const server = await createSupabaseServerClient();
  const { data: row } = await server.rpc("get_public_recording", {
    p_creator_slug: creatorSlug.replace(/^@/, ""), p_recording_slug: recordingSlug,
  }).maybeSingle<{ id: string; slug: string; title: string; description: string | null; has_cover: boolean;
    duration_seconds: number | null; for_sale: boolean; price_cents: number | null; rating_average: number | null;
    rating_count: number; creator_id: string; creator_name: string; creator_slug: string }>().throwOnError();
  if (!row) return null;
  const access = await getRecordingAccess(row.id, await currentUserId());
  const recording = access === "none" ? null : await new SupabaseRecordingRepository(server).getById(row.id);
  if (access !== "none" && !recording) return null;
  return {
    access, recording,
    publicRecording: {
      id: row.id, slug: row.slug, title: row.title, description: row.description ?? undefined,
      hasCover: row.has_cover, durationSeconds: row.duration_seconds ?? undefined,
      forSale: row.for_sale, priceCents: row.price_cents ?? undefined,
      ratingAverage: row.rating_average ?? undefined, ratingCount: row.rating_count,
      creatorId: row.creator_id, creatorName: row.creator_name, creatorSlug: row.creator_slug,
    },
  };
}

export function recordingBucket() {
  return createSupabaseAdminClient().storage.from(RECORDINGS_BUCKET);
}

export async function signedRedirect(path?: string, expiresInSeconds = RECORDING_COVER_URL_TTL_SECONDS) {
  if (!path) return failure(404);
  const { data } = await recordingBucket().createSignedUrl(path, expiresInSeconds);
  if (!data) return failure(404);
  return new Response(null, { status: 302, headers: {
    Location: data.signedUrl, "Cache-Control": "private, no-store",
  } });
}
