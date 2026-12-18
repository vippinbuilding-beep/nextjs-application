import type { SupabaseClient } from "@supabase/supabase-js";
import type { Recording, RecordingComment, RecordingProgress, RecordingPurchase, PurchasedRecording } from "@vippin/core/models/recording";
import type { RecordingInput, RecordingRepository, RecordingSaleInput } from "@vippin/core/repositories/recording-repository";

export interface RecordingRow {
  id: string;
  area_id: string;
  creator_id: string;
  event_id: string | null;
  slug: string;
  title: string;
  description: string | null;
  cover_path: string | null;
  storage_path: string | null;
  size_bytes: number | null;
  duration_seconds: number | null;
  status: Recording["status"];
  published: boolean;
  published_at: string | null;
  for_sale: boolean;
  price_cents: number | null;
  rating_average: number | null;
  rating_count: number;
  comment_count: number;
  created_at: string;
  updated_at: string;
}

export function toRecording(row: RecordingRow): Recording {
  return {
    id: row.id,
    areaId: row.area_id,
    creatorId: row.creator_id,
    eventId: row.event_id ?? undefined,
    slug: row.slug,
    title: row.title,
    description: row.description ?? undefined,
    coverPath: row.cover_path ?? undefined,
    storagePath: row.storage_path ?? undefined,
    sizeBytes: row.size_bytes ?? undefined,
    durationSeconds: row.duration_seconds ?? undefined,
    status: row.status,
    published: row.published,
    publishedAt: row.published_at ? new Date(row.published_at) : undefined,
    forSale: row.for_sale,
    priceCents: row.price_cents ?? undefined,
    ratingAverage: row.rating_average ?? undefined,
    ratingCount: row.rating_count,
    commentCount: row.comment_count,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

export interface RecordingCommentRow {
  id: string;
  recording_id: string;
  user_id: string;
  author_name: string;
  author_avatar_url: string | null;
  body: string;
  created_at: string;
}

export function toRecordingComment(row: RecordingCommentRow): RecordingComment {
  return {
    id: row.id,
    recordingId: row.recording_id,
    userId: row.user_id,
    authorName: row.author_name,
    authorAvatarUrl: row.author_avatar_url ?? undefined,
    body: row.body,
    createdAt: new Date(row.created_at),
  };
}

export interface RecordingPurchaseRow {
  id: string;
  recording_id: string;
  creator_id: string;
  buyer_id: string;
  amount_cents: number;
  platform_fee_cents: number;
  creator_amount_cents: number;
  status: RecordingPurchase["status"];
  paid_at: string | null;
  created_at: string;
}

export function toRecordingPurchase(row: RecordingPurchaseRow): RecordingPurchase {
  return {
    id: row.id,
    recordingId: row.recording_id,
    creatorId: row.creator_id,
    buyerId: row.buyer_id,
    amountCents: row.amount_cents,
    platformFeeCents: row.platform_fee_cents,
    creatorAmountCents: row.creator_amount_cents,
    status: row.status,
    paidAt: row.paid_at ? new Date(row.paid_at) : undefined,
    createdAt: new Date(row.created_at),
  };
}

function fields(input: RecordingInput) {
  return { title: input.title.trim(), description: input.description, event_id: input.eventId };
}

export class SupabaseRecordingRepository implements RecordingRepository {
  constructor(private readonly client: SupabaseClient) {}

  private async userId() {
    const { data: { user } } = await this.client.auth.getUser();
    if (!user) throw new Error("Entre na sua conta.");
    return user.id;
  }

  async listByArea(areaId: string) {
    const { data } = await this.client.from("recordings").select().eq("area_id", areaId)
      .order("created_at", { ascending: false }).throwOnError();
    return data.map(toRecording);
  }

  async listPublishedByArea(areaId: string) {
    const { data } = await this.client.from("recordings").select().eq("area_id", areaId)
      .eq("published", true).order("published_at", { ascending: false }).throwOnError();
    return data.map(toRecording);
  }

  private async find(filters: Record<string, string | boolean>) {
    const { data } = await this.client.from("recordings").select().match(filters).maybeSingle().throwOnError();
    return data ? toRecording(data) : null;
  }

  getById(id: string) { return this.find({ id }); }
  getBySlug(areaId: string, slug: string) { return this.find({ area_id: areaId, slug }); }
  getPublishedByEvent(eventId: string) { return this.find({ event_id: eventId, published: true }); }

  async create(areaId: string, input: RecordingInput) {
    const { data: slug } = await this.client.rpc("claim_recording_slug", {
      p_area_id: areaId, p_title: input.title,
    }).throwOnError();
    const { data } = await this.client.from("recordings").insert({ area_id: areaId, slug, ...fields(input) })
      .select().single().throwOnError();
    return toRecording(data);
  }

  async update(id: string, input: RecordingInput) {
    const { data } = await this.client.from("recordings").update(fields(input)).eq("id", id)
      .select().single().throwOnError();
    return toRecording(data);
  }

  async updateSale(id: string, input: RecordingSaleInput) {
    const { data } = await this.client.from("recordings").update({
      for_sale: input.forSale, price_cents: input.forSale ? input.priceCents : null,
    }).eq("id", id).select().single().throwOnError();
    return toRecording(data);
  }

  async listComments(recordingId: string) {
    const { data } = await this.client.from("recording_comments").select().eq("recording_id", recordingId)
      .is("deleted_at", null).order("created_at", { ascending: false }).throwOnError();
    return data.map(toRecordingComment);
  }

  async addComment(recordingId: string, body: string) {
    const { data } = await this.client.from("recording_comments")
      .insert({ recording_id: recordingId, body: body.trim() }).select().single().throwOnError();
    return toRecordingComment(data);
  }

  async deleteComment(commentId: string) {
    await this.client.rpc("delete_recording_comment", { p_comment_id: commentId }).throwOnError();
  }

  async getRatingSummary(recordingId: string) {
    const userId = await this.userId();
    const [recording, { data }] = await Promise.all([
      this.getById(recordingId),
      this.client.from("recording_ratings").select("stars").eq("recording_id", recordingId)
        .eq("user_id", userId).maybeSingle().throwOnError(),
    ]);
    return { average: recording?.ratingAverage, count: recording?.ratingCount ?? 0, mine: data?.stars };
  }

  async rate(recordingId: string, stars: number) {
    await this.client.from("recording_ratings").upsert({
      recording_id: recordingId, user_id: await this.userId(), stars,
    }).throwOnError();
    return this.getRatingSummary(recordingId);
  }

  async listMyProgress(areaId: string): Promise<RecordingProgress[]> {
    const { data, error } = await this.client.from("recording_progress")
      .select("recording_id,position_seconds,duration_seconds,completed,updated_at,recordings!inner(area_id,published)")
      .eq("user_id", await this.userId())
      .eq("recordings.area_id", areaId)
      .eq("recordings.published", true)
      .order("updated_at", { ascending: false });
    if (error) throw new Error("Não foi possível carregar o progresso.");
    return data.map((row) => ({
      recordingId: row.recording_id,
      positionSeconds: row.position_seconds,
      durationSeconds: row.duration_seconds ?? undefined,
      completed: row.completed,
      updatedAt: new Date(row.updated_at),
    }));
  }

  async saveProgress(
    recordingId: string,
    positionSeconds: number,
    durationSeconds: number
  ): Promise<void> {
    const { error } = await this.client.rpc("save_recording_progress", {
      p_recording_id: recordingId,
      p_position: positionSeconds,
      p_duration: durationSeconds,
    });
    if (error) throw new Error("Não foi possível salvar o progresso.");
  }

  async listMyPurchases(): Promise<PurchasedRecording[]> {
    const { data } = await this.client.rpc("get_my_recording_purchases").throwOnError();
    return data.map((row: {
      purchase_id: string; recording_id: string; recording_slug: string; title: string;
      has_cover: boolean; creator_name: string; creator_slug: string; paid_at: string;
    }) => ({
      purchaseId: row.purchase_id, recordingId: row.recording_id, recordingSlug: row.recording_slug,
      title: row.title, hasCover: row.has_cover, creatorName: row.creator_name,
      creatorSlug: row.creator_slug, paidAt: new Date(row.paid_at),
    }));
  }
}
