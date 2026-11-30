import type {
  CommunityAttachment,
  CommunityChannel,
  CommunityPerson,
  CommunityPost,
  CommunityPostPage,
  CommunityPostPolicy,
  CommunityReactionSummary,
} from "../models/community";

export interface CommunityChannelInput {
  name: string;
  description?: string | null;
  postPolicy: CommunityPostPolicy;
  /** Vazio ou nulo = todos os planos. */
  planIds?: string[] | null;
}

export interface CreateCommunityPostInput {
  areaId: string;
  channelId: string;
  authorId: string;
  parentId?: string;
  body: string;
  attachments: CommunityAttachment[];
  mentions: string[];
}

export type CommunityModerationAction =
  | { action: "mute"; until: Date }
  | { action: "unmute" }
  | { action: "remove" };

export interface CommunityRepository {
  /** Canais que o usuário logado enxerga (lista vazia para quem não é membro). */
  listChannels(areaId: string): Promise<CommunityChannel[]>;
  createChannel(areaId: string, data: CommunityChannelInput): Promise<CommunityChannel>;
  updateChannel(channelId: string, data: CommunityChannelInput): Promise<void>;
  deleteChannel(channelId: string): Promise<void>;
  /** Grava a nova ordem (posição = índice na lista). */
  reorderChannels(orderedIds: string[]): Promise<void>;

  /** Posts do canal (sem respostas), do mais novo para trás. */
  listPosts(channelId: string, options?: { before?: Date }): Promise<CommunityPostPage>;
  listPinned(channelId: string): Promise<CommunityPost[]>;
  getPost(postId: string): Promise<CommunityPost | null>;
  listReplies(postId: string): Promise<CommunityPost[]>;
  createPost(data: CreateCommunityPostInput): Promise<CommunityPost>;
  editPost(postId: string, body: string): Promise<void>;
  deletePost(postId: string): Promise<void>;
  setPinned(postId: string, pinned: boolean): Promise<void>;
  /** Sobe a imagem (upload presigned) e devolve o anexo para o post. */
  uploadImage(channelId: string, file: File): Promise<CommunityAttachment>;

  listReactions(
    postIds: string[],
    userId: string
  ): Promise<Record<string, CommunityReactionSummary[]>>;
  setReaction(postId: string, userId: string, emoji: string, active: boolean): Promise<void>;

  markRead(channelId: string, userId: string): Promise<void>;
  /** Não lidas por canal (no máximo 100 cada). */
  getUnreadCounts(areaId: string): Promise<Record<string, number>>;

  /** Dados públicos de participantes (autores dos posts). */
  getPeople(areaId: string, userIds: string[]): Promise<CommunityPerson[]>;
  /** Busca para o autocomplete de `@`. */
  searchPeople(areaId: string, query: string): Promise<CommunityPerson[]>;

  /** Até quando o usuário logado está silenciado na área (indefinido = não está). */
  getMyMutedUntil(areaId: string, userId: string): Promise<Date | undefined>;

  /** Moderação do criador sobre um membro. */
  moderateMember(
    areaId: string,
    userId: string,
    action: CommunityModerationAction
  ): Promise<void>;
}
