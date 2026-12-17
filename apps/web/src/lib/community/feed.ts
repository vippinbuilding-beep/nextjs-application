import type { CommunityPost, CommunityPostPolicy } from "@vippin/core/models/community";
import { isSameDay } from "@/lib/community/format";

/** Mensagens seguidas do mesmo autor dentro dessa janela formam um grupo. */
export const GROUP_WINDOW_MS = 5 * 60_000;

/** Verdadeiro quando o post abre um grupo novo (mostra avatar e nome). */
export function startsGroup(previous: CommunityPost | undefined, post: CommunityPost): boolean {
  if (!previous) return true;
  if (previous.deletedAt || post.deletedAt) return true;
  if (post.replyToId) return true;
  if (previous.authorId !== post.authorId) return true;
  if (!isSameDay(previous.createdAt, post.createdAt)) return true;
  return post.createdAt.getTime() - previous.createdAt.getTime() > GROUP_WINDOW_MS;
}

export type QuoteState =
  | { kind: "post"; post: CommunityPost }
  | { kind: "deleted" }
  | { kind: "missing" };

/** Estado da citação; `known` junta a lista carregada e os posts buscados por id. */
export function resolveQuote(
  replyToId: string,
  known: ReadonlyMap<string, CommunityPost>
): QuoteState {
  const original = known.get(replyToId);
  if (!original) return { kind: "missing" };
  if (original.deletedAt) return { kind: "deleted" };
  return { kind: "post", post: original };
}

/**
 * Índice do primeiro post de outra pessoa depois da última leitura (-1 = nenhum).
 * Respostas de thread convertidas não contam, como na contagem do banco.
 */
export function firstUnreadIndex(
  posts: CommunityPost[],
  lastReadAt: Date | undefined,
  userId: string
): number {
  if (!lastReadAt) return -1;
  return posts.findIndex(
    (post) =>
      !post.fromThread &&
      post.authorId !== userId &&
      post.createdAt.getTime() > lastReadAt.getTime()
  );
}

/**
 * Junta uma página de posts mais antigos antes da lista atual, sem repetir os
 * que já estão nela (um salto pode ter carregado a mesma página antes).
 */
export function prependUnique(
  older: CommunityPost[],
  current: CommunityPost[] | null | undefined
): CommunityPost[] {
  const list = current ?? [];
  const ids = new Set(list.map((post) => post.id));
  // Sempre uma lista nova: quem chama já marcou a rolagem a restaurar no
  // próximo render.
  return [...older.filter((post) => !ids.has(post.id)), ...list];
}

/** Se o botão "Responder" vale: silenciado, canal só de avisos (para membro) ou apagada não. */
export function canReply(input: {
  muted: boolean;
  postPolicy: CommunityPostPolicy;
  isOwner: boolean;
  deleted: boolean;
}): boolean {
  if (input.muted || input.deleted) return false;
  return input.postPolicy === "members" || input.isOwner;
}

/** Id da mensagem em foco na URL; `thread` é o parâmetro das notificações antigas. */
export function normalizeFocusParam(params: URLSearchParams): string | null {
  return params.get("post") || params.get("thread") || null;
}
