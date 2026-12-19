import { supabase } from "../../client/client";
import { COMMUNITY_BUCKET } from "../../constants/buckets";
import { COMMUNITY_LIMITS } from "@vippin/core/domain/community";
import { readPresenceRows } from "@vippin/core/domain/community-presence";
import type {
  CommunityAttachment,
  CommunityChannel,
  CommunityMembersPage,
  CommunityPerson,
  CommunityPost,
  CommunityPostPage,
  CommunityPostPolicy,
  CommunityReactionSummary,
  PresenceActivity,
  PresenceEntry,
} from "@vippin/core/models/community";
import type {
  CommunityChannelInput,
  CommunityModerationAction,
  CommunityRepository,
  CreateCommunityPostInput,
} from "@vippin/core/repositories/community-repository";

const CHANNELS = "community_channels";
const POSTS = "community_posts";
const REACTIONS = "community_reactions";
const READS = "community_channel_reads";

const POST_COLUMNS =
  "id, channel_id, area_id, author_id, reply_to_id, from_thread, body, attachments, mentions, pinned_at, edited_at, deleted_at, created_at";

export type CommunityChannelRow = {
  id: string;
  area_id: string;
  name: string;
  emoji?: string | null;
  description: string | null;
  post_policy: string;
  plan_ids: string[] | null;
  position: number | null;
  created_at: string | null;
  updated_at: string | null;
};

export type CommunityPostRow = {
  id: string;
  channel_id: string;
  area_id: string;
  author_id: string;
  reply_to_id: string | null;
  from_thread: boolean | null;
  body: string | null;
  attachments: unknown;
  mentions: string[] | null;
  pinned_at: string | null;
  edited_at: string | null;
  deleted_at: string | null;
  created_at: string | null;
};

function mapWriteError(error: { code?: string; message: string }): Error {
  const message = error.message;
  if (message.includes("community_channels_limit")) {
    return new Error(`Você pode ter no máximo ${COMMUNITY_LIMITS.maxChannels} canais.`);
  }
  if (error.code === "23505" && message.includes("community_channels")) {
    return new Error("Já existe um canal com esse nome.");
  }
  if (message.includes("community_channels_name_format")) {
    return new Error("Use só letras, números e hífen no nome do canal (até 32).");
  }
  if (message.includes("community_posts_body_len")) {
    return new Error(`A mensagem pode ter no máximo ${COMMUNITY_LIMITS.postBodyMax} caracteres.`);
  }
  if (message.includes("community_posts_attachments")) {
    return new Error("Não foi possível anexar essa imagem.");
  }
  if (error.code === "42501") {
    // Insert barrado pela policy: canal só do criador, silenciado ou sem acesso.
    return new Error("Você não pode publicar aqui agora.");
  }
  if (error.code === "P0001") return new Error(message);
  return new Error(message);
}

async function readApiError(response: Response, fallback: string): Promise<Error> {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return new Error(body?.error ?? fallback);
}

function toAttachments(value: unknown): CommunityAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    if (typeof record.path !== "string") return [];
    return [
      {
        path: record.path,
        mime: typeof record.mime === "string" ? record.mime : undefined,
        width: typeof record.width === "number" ? record.width : undefined,
        height: typeof record.height === "number" ? record.height : undefined,
      },
    ];
  });
}

export function toCommunityChannel(row: CommunityChannelRow): CommunityChannel {
  return {
    id: row.id,
    areaId: row.area_id,
    name: row.name,
    emoji: row.emoji ?? undefined,
    description: row.description ?? undefined,
    postPolicy: row.post_policy as CommunityPostPolicy,
    planIds: row.plan_ids && row.plan_ids.length > 0 ? row.plan_ids : undefined,
    position: row.position ?? 0,
    createdAt: row.created_at ? new Date(row.created_at) : new Date(),
    updatedAt: row.updated_at ? new Date(row.updated_at) : new Date(),
  };
}

/** Também usado pelo Realtime (o payload vem no mesmo formato da linha). */
export function toCommunityPost(row: CommunityPostRow): CommunityPost {
  return {
    id: row.id,
    channelId: row.channel_id,
    areaId: row.area_id,
    authorId: row.author_id,
    replyToId: row.reply_to_id ?? undefined,
    fromThread: row.from_thread === true,
    body: row.body ?? "",
    attachments: toAttachments(row.attachments),
    mentions: row.mentions ?? [],
    pinnedAt: row.pinned_at ? new Date(row.pinned_at) : undefined,
    editedAt: row.edited_at ? new Date(row.edited_at) : undefined,
    deletedAt: row.deleted_at ? new Date(row.deleted_at) : undefined,
    createdAt: row.created_at ? new Date(row.created_at) : new Date(),
  };
}

function channelRow(data: CommunityChannelInput) {
  const description = data.description?.trim();
  return {
    name: data.name.trim().toLowerCase(),
    emoji: data.emoji?.trim() ? data.emoji.trim() : null,
    description: description ? description : null,
    post_policy: data.postPolicy,
    plan_ids: data.planIds && data.planIds.length > 0 ? data.planIds : null,
  };
}

/** Lê largura e altura da imagem no browser (para reservar o espaço no post). */
async function readImageSize(file: File): Promise<{ width?: number; height?: number }> {
  if (typeof createImageBitmap !== "function") return {};
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return {};
  }
}

export class SupabaseCommunityRepository implements CommunityRepository {
  async listChannels(areaId: string): Promise<CommunityChannel[]> {
    const { data, error } = await supabase
      .from(CHANNELS)
      .select("*")
      .eq("area_id", areaId)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as CommunityChannelRow[]).map(toCommunityChannel);
  }

  async createChannel(areaId: string, data: CommunityChannelInput): Promise<CommunityChannel> {
    const { data: last } = await supabase
      .from(CHANNELS)
      .select("position")
      .eq("area_id", areaId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data: saved, error } = await supabase
      .from(CHANNELS)
      .insert({
        ...channelRow(data),
        area_id: areaId,
        position: ((last?.position as number | undefined) ?? -1) + 1,
      })
      .select("*")
      .single();
    if (error) throw mapWriteError(error);
    return toCommunityChannel(saved as CommunityChannelRow);
  }

  async updateChannel(channelId: string, data: CommunityChannelInput): Promise<void> {
    const { error } = await supabase.from(CHANNELS).update(channelRow(data)).eq("id", channelId);
    if (error) throw mapWriteError(error);
  }

  async deleteChannel(channelId: string): Promise<void> {
    const { error } = await supabase.from(CHANNELS).delete().eq("id", channelId);
    if (error) throw mapWriteError(error);
  }

  async reorderChannels(orderedIds: string[]): Promise<void> {
    const results = await Promise.all(
      orderedIds.map((id, position) =>
        supabase.from(CHANNELS).update({ position }).eq("id", id)
      )
    );
    const failed = results.find((result) => result.error);
    if (failed?.error) throw mapWriteError(failed.error);
  }

  async listPosts(
    channelId: string,
    options?: { before?: Date }
  ): Promise<CommunityPostPage> {
    let request = supabase
      .from(POSTS)
      .select(POST_COLUMNS)
      .eq("channel_id", channelId)
      .order("created_at", { ascending: false })
      .limit(COMMUNITY_LIMITS.pageSize + 1);
    if (options?.before) request = request.lt("created_at", options.before.toISOString());

    const { data, error } = await request;
    if (error) throw new Error(error.message);

    const rows = (data ?? []) as CommunityPostRow[];
    const hasMore = rows.length > COMMUNITY_LIMITS.pageSize;
    return {
      posts: rows.slice(0, COMMUNITY_LIMITS.pageSize).map(toCommunityPost).reverse(),
      hasMore,
    };
  }

  async listPinned(channelId: string): Promise<CommunityPost[]> {
    const { data, error } = await supabase
      .from(POSTS)
      .select(POST_COLUMNS)
      .eq("channel_id", channelId)
      .not("pinned_at", "is", null)
      .order("pinned_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return ((data ?? []) as CommunityPostRow[]).map(toCommunityPost);
  }

  async getPost(postId: string): Promise<CommunityPost | null> {
    const { data, error } = await supabase
      .from(POSTS)
      .select(POST_COLUMNS)
      .eq("id", postId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toCommunityPost(data as CommunityPostRow) : null;
  }

  async getPostsByIds(postIds: string[]): Promise<CommunityPost[]> {
    const ids = [...new Set(postIds)].slice(0, 100);
    if (ids.length === 0) return [];
    const { data, error } = await supabase.from(POSTS).select(POST_COLUMNS).in("id", ids);
    if (error) throw new Error(error.message);
    return ((data ?? []) as CommunityPostRow[]).map(toCommunityPost);
  }

  async createPost(data: CreateCommunityPostInput): Promise<CommunityPost> {
    const { data: saved, error } = await supabase
      .from(POSTS)
      .insert({
        channel_id: data.channelId,
        author_id: data.authorId,
        reply_to_id: data.replyToId ?? null,
        body: data.body.trim(),
        attachments: data.attachments,
        mentions: data.mentions.slice(0, COMMUNITY_LIMITS.mentionsMax),
        // O trigger confere e sobrescreve com a área do canal.
        area_id: data.areaId,
      })
      .select(POST_COLUMNS)
      .single();
    if (error) throw mapWriteError(error);
    return toCommunityPost(saved as CommunityPostRow);
  }

  async editPost(postId: string, body: string): Promise<void> {
    const { error } = await supabase.from(POSTS).update({ body: body.trim() }).eq("id", postId);
    if (error) throw mapWriteError(error);
  }

  async deletePost(postId: string): Promise<void> {
    const { error } = await supabase
      .from(POSTS)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", postId);
    if (error) throw mapWriteError(error);
  }

  async setPinned(postId: string, pinned: boolean): Promise<void> {
    const { error } = await supabase
      .from(POSTS)
      .update({ pinned_at: pinned ? new Date().toISOString() : null })
      .eq("id", postId);
    if (error) throw mapWriteError(error);
  }

  async uploadImage(channelId: string, file: File): Promise<CommunityAttachment> {
    const response = await fetch("/api/community/upload-url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        channelId,
        fileName: file.name,
        contentType: file.type,
        size: file.size,
      }),
    });
    if (!response.ok) {
      throw await readApiError(response, "Falha ao preparar o envio da imagem.");
    }

    const { path, token } = (await response.json()) as { path: string; token: string };
    const [{ error }, size] = await Promise.all([
      supabase.storage
        .from(COMMUNITY_BUCKET)
        .uploadToSignedUrl(path, token, file, { contentType: file.type }),
      readImageSize(file),
    ]);
    if (error) throw new Error(error.message);

    return { path, mime: file.type, ...size };
  }

  async listReactions(
    postIds: string[],
    userId: string
  ): Promise<Record<string, CommunityReactionSummary[]>> {
    if (postIds.length === 0) return {};
    const { data, error } = await supabase
      .from(REACTIONS)
      .select("post_id, user_id, emoji")
      .in("post_id", postIds);
    if (error) throw new Error(error.message);

    const byPost: Record<string, CommunityReactionSummary[]> = {};
    for (const row of (data ?? []) as { post_id: string; user_id: string; emoji: string }[]) {
      const list = (byPost[row.post_id] ??= []);
      let summary = list.find((item) => item.emoji === row.emoji);
      if (!summary) {
        summary = { emoji: row.emoji, count: 0, reactedByMe: false };
        list.push(summary);
      }
      summary.count += 1;
      if (row.user_id === userId) summary.reactedByMe = true;
    }
    return byPost;
  }

  async setReaction(
    postId: string,
    userId: string,
    emoji: string,
    active: boolean
  ): Promise<void> {
    const { error } = active
      ? await supabase
          .from(REACTIONS)
          .upsert(
            { post_id: postId, user_id: userId, emoji },
            { onConflict: "post_id,user_id,emoji", ignoreDuplicates: true }
          )
      : await supabase
          .from(REACTIONS)
          .delete()
          .eq("post_id", postId)
          .eq("user_id", userId)
          .eq("emoji", emoji);
    if (error) throw mapWriteError(error);
  }

  async markRead(channelId: string, userId: string): Promise<void> {
    const { error } = await supabase.from(READS).upsert(
      { channel_id: channelId, user_id: userId, last_read_at: new Date().toISOString() },
      { onConflict: "channel_id,user_id" }
    );
    if (error) throw new Error(error.message);
  }

  async getLastReadAt(channelId: string, userId: string): Promise<Date | undefined> {
    const { data, error } = await supabase
      .from(READS)
      .select("last_read_at")
      .eq("channel_id", channelId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const value = (data?.last_read_at as string | null | undefined) ?? null;
    return value ? new Date(value) : undefined;
  }

  async getUnreadCounts(areaId: string): Promise<Record<string, number>> {
    const { data, error } = await supabase.rpc("get_channel_unread_counts", {
      p_area_id: areaId,
    });
    if (error) throw new Error(error.message);
    const counts: Record<string, number> = {};
    for (const row of (data ?? []) as { channel_id: string; unread_count: number }[]) {
      counts[row.channel_id] = row.unread_count;
    }
    return counts;
  }

  async getPeople(areaId: string, userIds: string[]): Promise<CommunityPerson[]> {
    if (userIds.length === 0) return [];
    const params = new URLSearchParams({ ids: userIds.join(",") });
    const response = await fetch(`/api/community/${areaId}/people?${params}`, {
      cache: "no-store",
    });
    if (!response.ok) throw await readApiError(response, "Não foi possível carregar os membros.");
    const body = (await response.json()) as { people: CommunityPerson[] };
    return body.people;
  }

  async touchPresence(areaId: string, activity: PresenceActivity | undefined): Promise<void> {
    const { error } = await supabase.rpc("touch_area_presence", {
      p_area_id: areaId,
      p_activity: activity ?? null,
    });
    if (error) throw new Error(error.message);
  }

  async leavePresence(areaId: string): Promise<void> {
    const { error } = await supabase.rpc("leave_area_presence", { p_area_id: areaId });
    if (error) throw new Error(error.message);
  }

  async listPresence(areaId: string): Promise<PresenceEntry[]> {
    const { data, error } = await supabase.rpc("list_area_presence", { p_area_id: areaId });
    if (error) throw new Error(error.message);
    return readPresenceRows((data ?? []) as { user_id: string; activity: unknown }[]);
  }

  async searchPeople(areaId: string, query: string): Promise<CommunityPerson[]> {
    const params = new URLSearchParams({ q: query });
    const response = await fetch(`/api/community/${areaId}/people?${params}`, {
      cache: "no-store",
    });
    if (!response.ok) throw await readApiError(response, "Não foi possível buscar membros.");
    const body = (await response.json()) as { people: CommunityPerson[] };
    return body.people;
  }

  async listMembers(areaId: string, offset: number, query: string): Promise<CommunityMembersPage> {
    const params = new URLSearchParams({ offset: String(offset) });
    if (query.trim()) params.set("q", query.trim());
    const response = await fetch(`/api/community/${areaId}/members?${params}`, {
      cache: "no-store",
    });
    if (!response.ok) throw await readApiError(response, "Não foi possível carregar os membros.");
    return (await response.json()) as CommunityMembersPage;
  }

  async getMyMutedUntil(areaId: string, userId: string): Promise<Date | undefined> {
    const { data, error } = await supabase
      .from("memberships")
      .select("muted_until")
      .eq("area_id", areaId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const value = (data?.muted_until as string | null | undefined) ?? null;
    return value ? new Date(value) : undefined;
  }

  async moderateMember(
    areaId: string,
    userId: string,
    action: CommunityModerationAction
  ): Promise<void> {
    const response = await fetch(`/api/community/${areaId}/moderation`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId,
        action: action.action,
        until: action.action === "mute" ? action.until.toISOString() : undefined,
      }),
    });
    if (!response.ok) throw await readApiError(response, "Não foi possível moderar o membro.");
  }
}
