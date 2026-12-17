/** Quem publica no canal. */
export type CommunityPostPolicy = "creator_only" | "members";

export interface CommunityChannel {
  id: string;
  areaId: string;
  /** Nome estilo slug, exibido como `#nome`. */
  name: string;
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
}

export interface CommunityPostPage {
  /** Do mais antigo para o mais novo. */
  posts: CommunityPost[];
  hasMore: boolean;
}
