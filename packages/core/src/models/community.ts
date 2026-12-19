/** Quem publica no canal. */
export type CommunityPostPolicy = "creator_only" | "members";

export interface CommunityChannel {
  id: string;
  areaId: string;
  /** Nome estilo slug, exibido como `#nome`. */
  name: string;
  /** Emoji shown before the name (Discord style); visual only. */
  emoji?: string;
  description?: string;
  postPolicy: CommunityPostPolicy;
  /** Planos com acesso. Indefinido = todos os planos. */
  planIds?: string[];
  position: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CommunityAttachment {
  /** Caminho no bucket privado `community` (`{areaId}/{userId}/...`). */
  path: string;
  mime?: string;
  width?: number;
  height?: number;
}

export interface CommunityPost {
  id: string;
  channelId: string;
  areaId: string;
  authorId: string;
  /** Mensagem citada, quando este post é uma resposta (mesmo canal). */
  replyToId?: string;
  /** Resposta de thread antiga convertida em citação: nunca conta como nova. */
  fromThread: boolean;
  body: string;
  attachments: CommunityAttachment[];
  mentions: string[];
  pinnedAt?: Date;
  editedAt?: Date;
  /** Lápide: corpo e anexos já vêm vazios. */
  deletedAt?: Date;
  createdAt: Date;
}

export interface CommunityReactionSummary {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

/** Dados públicos de quem participa da comunidade (autor, menção). */
export interface CommunityPerson {
  id: string;
  name: string;
  slug?: string;
  avatarPath?: string;
  avatarUrl?: string;
  isOwner: boolean;
  /** Role in the area, like a Discord role: the plan name ("Criador" for the owner). */
  role?: string;
}

/**
 * What someone is doing, as a code: the viewer builds the text, so nobody can
 * write free text under someone else's name.
 */
export type PresenceActivity =
  | { kind: "home" | "agenda" | "people" | "jobs" | "community" }
  | { kind: "channel"; channel: string }
  | { kind: "video"; videoId: string };

/** One person online, as confirmed by the database (`list_area_presence`). */
export interface PresenceEntry {
  userId: string;
  activity?: PresenceActivity;
}

/** Who is online in the area right now, ready to show. */
export interface CommunityPresenceMember {
  userId: string;
  name: string;
  avatarPath?: string;
  avatarUrl?: string;
  isOwner: boolean;
  /** Short pt-BR text of what they are doing ("vendo Cor que conta história", "em #geral"). */
  activity?: string;
}

/** One page of the "Membros" tab. */
export interface CommunityMembersPage {
  /** Owner first (only on the first page), then members by join date. */
  people: CommunityPerson[];
  /** Active members matching the search (the owner is not counted). */
  total: number;
  hasMore: boolean;
}

export interface CommunityPostPage {
  /** Do mais antigo para o mais novo. */
  posts: CommunityPost[];
  hasMore: boolean;
}
