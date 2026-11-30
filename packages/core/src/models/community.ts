/** Quem publica posts novos no canal (respostas em thread são livres). */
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
  /** Preenchido nas respostas de thread (um nível só). */
  parentId?: string;
  body: string;
  attachments: CommunityAttachment[];
  mentions: string[];
  replyCount: number;
  lastReplyAt?: Date;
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
