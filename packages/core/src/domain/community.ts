/**
 * Limites e regras da comunidade da área de membros. Espelham as CHECK
 * constraints e triggers de `20261211_community_channels.sql`,
 * `20261212_community_posts.sql` e `20261213_community_reactions.sql`
 * (o banco é a garantia; aqui é só UX). Valores da decisão D7 da issue #25.
 */
export const COMMUNITY_LIMITS = {
  maxChannels: 30,
  channelNameMax: 32,
  channelDescriptionMax: 200,
  postBodyMax: 4000,
  attachmentsMax: 10,
  imageMaxBytes: 10 * 1024 * 1024,
  mentionsMax: 20,
  pageSize: 30,
} as const;

export const COMMUNITY_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

/** Mesma lista do CHECK `community_reactions_emoji_valid`. */
export const COMMUNITY_REACTIONS = ["👍", "❤️", "😂", "🎉", "🔥", "👀"] as const;

export type CommunityReactionEmoji = (typeof COMMUNITY_REACTIONS)[number];

export function isCommunityReaction(value: string): value is CommunityReactionEmoji {
  return (COMMUNITY_REACTIONS as readonly string[]).includes(value);
}

/** Caminho da comunidade no perfil do criador (sem canal = primeiro canal). */
export function communityPath(creatorSlug: string, channelName?: string): string {
  const base = `/@${creatorSlug}/membros/comunidade`;
  return channelName ? `${base}/${channelName}` : base;
}

/** "Membros" tab of the member area: `/@{creator}/membros/pessoas`. */
export function memberDirectoryPath(creatorSlug: string): string {
  return `/@${creatorSlug}/membros/pessoas`;
}

/** People per page in the "Membros" tab. */
export const MEMBER_DIRECTORY_PAGE_SIZE = 24;

/** Highest offset the "Membros" tab accepts (well past any real area). */
export const MEMBER_DIRECTORY_MAX_OFFSET = 100_000;

/**
 * Offset from the query string: a whole number from 0 to the cap. Anything
 * else ("1e999", "-3", "abc") becomes 0 instead of reaching the database.
 */
export function parseMemberDirectoryOffset(value: string | null): number {
  const offset = Number(value ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return 0;
  return Math.min(offset, MEMBER_DIRECTORY_MAX_OFFSET);
}

/**
 * Offset for "Ver mais", or null while the loaded list belongs to another
 * search (its first page has not arrived yet). The owner is the extra first
 * row of page one, so the offset counts members only.
 */
export function memberDirectoryNextOffset(
  list: { query: string; people: { isOwner: boolean }[] } | null,
  query: string
): number | null {
  if (!list || list.query !== query) return null;
  return list.people.filter((person) => !person.isOwner).length;
}

/**
 * Search term for people (`@` autocomplete and "Membros" tab): no leading `@`,
 * no characters that break the PostgREST `or` filter, at most 40 characters.
 */
export function sanitizePeopleQuery(query: string): string {
  return query.trim().replace(/^@/, "").replace(/[,()"]/g, "").slice(0, 40);
}

const CHANNEL_NAME_PATTERN =/^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Converte o que a pessoa digitou em nome de canal: minúsculas, sem acento,
 * espaços viram hífen. "Bate-papo Geral" → "bate-papo-geral".
 */
export function normalizeChannelName(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^#/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, COMMUNITY_LIMITS.channelNameMax)
    .replace(/-+$/g, "");
}

export function validateChannelName(name: string): string | null {
  if (!name) return "Dê um nome ao canal.";
  if (name.length > COMMUNITY_LIMITS.channelNameMax) {
    return `O nome do canal pode ter no máximo ${COMMUNITY_LIMITS.channelNameMax} caracteres.`;
  }
  if (!CHANNEL_NAME_PATTERN.test(name)) {
    return "Use só letras, números e hífen no nome do canal.";
  }
  return null;
}

export function validatePostBody(body: string, attachmentCount: number): string | null {
  if (body.length > COMMUNITY_LIMITS.postBodyMax) {
    return `A mensagem pode ter no máximo ${COMMUNITY_LIMITS.postBodyMax} caracteres.`;
  }
  if (!body.trim() && attachmentCount === 0) {
    return "Escreva algo ou anexe uma imagem.";
  }
  if (attachmentCount > COMMUNITY_LIMITS.attachmentsMax) {
    return `Você pode anexar até ${COMMUNITY_LIMITS.attachmentsMax} imagens.`;
  }
  return null;
}

/** Membro silenciado não publica até `mutedUntil`. */
export function isMutedNow(mutedUntil: Date | undefined, now: Date = new Date()): boolean {
  return Boolean(mutedUntil && mutedUntil.getTime() > now.getTime());
}

/** Opções de silenciar no menu de moderação (em horas; null = até desfazer). */
export const COMMUNITY_MUTE_OPTIONS = [
  { label: "Por 24 horas", hours: 24 },
  { label: "Por 7 dias", hours: 24 * 7 },
  { label: "Até eu desfazer", hours: null },
] as const;

/** "Até eu desfazer" grava uma data bem distante. */
export const COMMUNITY_MUTE_FOREVER_YEARS = 100;

export function muteUntilFromHours(hours: number | null, now: Date = new Date()): Date {
  if (hours === null) {
    const forever = new Date(now);
    forever.setFullYear(forever.getFullYear() + COMMUNITY_MUTE_FOREVER_YEARS);
    return forever;
  }
  return new Date(now.getTime() + hours * 60 * 60 * 1000);
}

/** Emojis offered in the channel editor (any other emoji can be pasted). */
export const CHANNEL_EMOJI_SUGGESTIONS = [
  "📢", "💬", "👋", "📌", "📜", "💡", "🎬", "🎥", "✂️", "🎨", "🔥", "⭐", "🏆", "💼", "📚", "❓",
] as const;

const EMOJI_PATTERN = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

/**
 * Channel emoji shown before its name (Discord style). Keeps only the first
 * emoji of the input; letters, digits or anything that is not an emoji → "".
 */
export function normalizeChannelEmoji(input: string): string {
  const text = input.trim();
  if (!text) return "";
  const segmenter = new Intl.Segmenter("pt-BR", { granularity: "grapheme" });
  const first = segmenter.segment(text)[Symbol.iterator]().next().value?.segment ?? "";
  if (!EMOJI_PATTERN.test(first) || /[\p{L}\p{N}\s]/u.test(first.replace(/[⃣️]/g, ""))) return "";
  return first;
}
