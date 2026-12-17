"use client";

import { ArrowDown, Loader2, Megaphone, MessagesSquare, Pin } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { CommunityComposer } from "@/components/community/community-composer";
import { useCommunity } from "@/components/community/community-context";
import { CommunityPostItem } from "@/components/community/community-post";
import { usePostActions, type ReactionsMap } from "@/components/community/use-post-actions";
import {
  canReply,
  firstUnreadIndex,
  normalizeFocusParam,
  resolveQuote,
  startsGroup,
} from "@/lib/community/feed";
import { formatDateTime, formatDayLabel, isSameDay } from "@/lib/community/format";
import { subscribeToCommunityPosts } from "@/lib/community/realtime";
import { toast } from "@/lib/toast";
import { isMutedNow } from "@vippin/core/domain/community";
import type { CommunityChannel, CommunityPost } from "@vippin/core/models/community";
import { communityRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@vippin/ui/popover";

/** Distância do fim (px) em que ainda seguimos as mensagens novas. */
const STICK_TO_BOTTOM_PX = 160;
/** Páginas anteriores que buscamos atrás de uma mensagem citada/linkada. */
const MAX_JUMP_PAGES = 5;
/** Quantos ids o `getPostsByIds` aceita por chamada. */
const QUOTE_BATCH = 100;

export function CommunityChannelView({ channelName }: { channelName: string }) {
  const { channels } = useCommunity();
  const channel = channels.find((item) => item.name === channelName);
  // O shell redireciona para o primeiro canal quando o nome não existe.
  if (!channel) return null;
  return <ChannelFeed key={channel.id} channel={channel} />;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function ChannelFeed({ channel }: { channel: CommunityChannel }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const focusPostId = normalizeFocusParam(searchParams);
  const legacyThreadLink = searchParams.has("thread");

  const { userId, isOwner, mutedUntil, creatorName, ensurePeople, setActiveChannelId } =
    useCommunity();
  const [posts, setPosts] = useState<CommunityPost[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pinned, setPinned] = useState<CommunityPost[]>([]);
  const [reactions, setReactions] = useState<ReactionsMap>({});
  const [newIds, setNewIds] = useState<Set<string>>(() => new Set());
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Originais citados que não estão na lista (buscados por id). */
  const [quoted, setQuoted] = useState<Map<string, CommunityPost>>(() => new Map());
  const [loadingQuotes, setLoadingQuotes] = useState<Set<string>>(() => new Set());
  /** Primeira mensagem não lida quando o canal abriu (linha "Novas mensagens"). */
  const [unreadFromId, setUnreadFromId] = useState<string | null>(null);
  const [showNewer, setShowNewer] = useState(false);
  const [replyTo, setReplyTo] = useState<CommunityPost | null>(null);
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const unreadLineRef = useRef<HTMLDivElement>(null);
  const restoreScroll = useRef<{ height: number; top: number } | null>(null);
  const stickToBottom = useRef(true);
  const initialScrollDone = useRef(false);
  const requestedQuotes = useRef(new Set<string>());
  const handledFocus = useRef<string | null>(null);
  const jumping = useRef(false);
  const highlightTimer = useRef<number | undefined>(undefined);
  const postsRef = useRef(posts);
  postsRef.current = posts;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;

  const markRead = useCallback(() => {
    void communityRepository.markRead(channel.id, userId).catch(() => undefined);
  }, [channel.id, userId]);

  useEffect(() => {
    setActiveChannelId(channel.id);
    return () => setActiveChannelId(null);
  }, [channel.id, setActiveChannelId]);

  useEffect(() => () => window.clearTimeout(highlightTimer.current), []);

  const loadReactions = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const map = await communityRepository.listReactions(ids, userId).catch(() => ({}));
      setReactions((current) => ({ ...current, ...map }));
    },
    [userId]
  );

  const remember = useCallback(
    (list: CommunityPost[]) =>
      ensurePeople(list.flatMap((post) => [post.authorId, ...post.mentions])),
    [ensurePeople]
  );

  // Carga inicial. A última leitura vem antes do `markRead` (que a move).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [page, pinnedPosts, lastReadAt] = await Promise.all([
          communityRepository.listPosts(channel.id),
          communityRepository.listPinned(channel.id),
          communityRepository.getLastReadAt(channel.id, userId).catch(() => undefined),
        ]);
        if (cancelled) return;
        const shown = page.posts.filter((post) => !post.deletedAt);
        const unreadIndex = firstUnreadIndex(shown, lastReadAt, userId);
        stickToBottom.current = true;
        setPosts(page.posts);
        setHasMore(page.hasMore);
        setPinned(pinnedPosts);
        setUnreadFromId(unreadIndex >= 0 ? shown[unreadIndex]!.id : null);
        remember([...page.posts, ...pinnedPosts]);
        void loadReactions(page.posts.map((post) => post.id));
        markRead();
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Não foi possível carregar o canal.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [channel.id, userId, remember, loadReactions, markRead]);

  // Citações de mensagens fora da página carregada: busca por id, em lote.
  useEffect(() => {
    if (!posts) return;
    const loadedIds = new Set(posts.map((post) => post.id));
    const missing = [
      ...new Set(
        [...posts, ...pinned].flatMap((post) =>
          post.replyToId && !loadedIds.has(post.replyToId) ? [post.replyToId] : []
        )
      ),
    ].filter((id) => !requestedQuotes.current.has(id));
    if (missing.length === 0) return;

    missing.forEach((id) => requestedQuotes.current.add(id));
    setLoadingQuotes((current) => new Set([...current, ...missing]));
    for (let index = 0; index < missing.length; index += QUOTE_BATCH) {
      const batch = missing.slice(index, index + QUOTE_BATCH);
      communityRepository
        .getPostsByIds(batch)
        .then((found) => {
          setQuoted((current) => {
            const next = new Map(current);
            found.forEach((post) => next.set(post.id, post));
            return next;
          });
          remember(found);
        })
        .catch(() => {
          // Fica como "indisponível"; tenta de novo na próxima mudança da lista.
          batch.forEach((id) => requestedQuotes.current.delete(id));
        })
        .finally(() => {
          setLoadingQuotes((current) => {
            const next = new Set(current);
            batch.forEach((id) => next.delete(id));
            return next;
          });
        });
    }
  }, [posts, pinned, remember]);

  /** Tudo que uma citação pode apontar: buscados por id, fixados e a lista. */
  const known = useMemo(() => {
    const map = new Map(quoted);
    pinned.forEach((post) => map.set(post.id, post));
    posts?.forEach((post) => map.set(post.id, post));
    return map;
  }, [quoted, pinned, posts]);

  // Rolagem: começa na linha de não lidas (ou no fim); ao carregar antigas,
  // mantém a posição.
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element || !posts) return;
    if (restoreScroll.current) {
      const { height, top } = restoreScroll.current;
      element.scrollTop = element.scrollHeight - height + top;
      restoreScroll.current = null;
      return;
    }
    if (!initialScrollDone.current) {
      initialScrollDone.current = true;
      const line = unreadLineRef.current;
      if (line) {
        line.scrollIntoView({ block: "center" });
        stickToBottom.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < STICK_TO_BOTTOM_PX;
        return;
      }
    }
    if (stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [posts]);

  /** Rola até o post e destaca; falso quando ele não está na tela. */
  const focusOn = useCallback((postId: string) => {
    const target = document.getElementById(`post-${postId}`);
    if (!target) return false;
    stickToBottom.current = false;
    target.scrollIntoView({ block: "center" });
    setHighlightId(postId);
    window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlightId(null), 2400);
    return true;
  }, []);

  /**
   * Leva até uma mensagem: se não está carregada, busca até 5 páginas
   * anteriores; não achou, avisa. As páginas buscadas ficam na lista.
   */
  const jumpTo = useCallback(
    async (postId: string) => {
      if (focusOn(postId)) return;
      const current = postsRef.current;
      if (!current || jumping.current) return;
      if (current.some((post) => post.id === postId && post.deletedAt)) {
        toast.error("Essa mensagem foi apagada.");
        return;
      }

      jumping.current = true;
      try {
        let oldest = current[0];
        let more = hasMoreRef.current;
        let loaded: CommunityPost[] = [];
        let target: CommunityPost | undefined;
        for (let page = 0; page < MAX_JUMP_PAGES && more && oldest && !target; page++) {
          const result = await communityRepository.listPosts(channel.id, {
            before: oldest.createdAt,
          });
          loaded = [...result.posts, ...loaded];
          more = result.hasMore;
          oldest = result.posts[0];
          target = result.posts.find((post) => post.id === postId);
        }

        if (loaded.length > 0) {
          const element = scrollRef.current;
          if (element) {
            restoreScroll.current = { height: element.scrollHeight, top: element.scrollTop };
          }
          setPosts((list) => {
            const ids = new Set((list ?? []).map((post) => post.id));
            return [...loaded.filter((post) => !ids.has(post.id)), ...(list ?? [])];
          });
          setHasMore(more);
          remember(loaded);
          void loadReactions(loaded.map((post) => post.id));
        }

        if (!target) toast.error("Essa mensagem é antiga demais para abrir aqui.");
        else if (target.deletedAt) toast.error("Essa mensagem foi apagada.");
        else setPendingFocus(postId);
      } catch {
        toast.error("Não foi possível abrir a mensagem.");
      } finally {
        jumping.current = false;
      }
    },
    [channel.id, focusOn, remember, loadReactions]
  );

  // Depois que as páginas buscadas entram no DOM, rola até a mensagem.
  useEffect(() => {
    if (!pendingFocus) return;
    focusOn(pendingFocus);
    setPendingFocus(null);
  }, [posts, pendingFocus, focusOn]);

  // `?post=` (e o antigo `?thread=` das notificações): abre focado na mensagem.
  useEffect(() => {
    if (!posts || !focusPostId || handledFocus.current === focusPostId) return;
    handledFocus.current = focusPostId;
    if (legacyThreadLink) {
      router.replace(`${pathname}?post=${encodeURIComponent(focusPostId)}`, { scroll: false });
    }
    void jumpTo(focusPostId);
  }, [posts, focusPostId, legacyThreadLink, pathname, router, jumpTo]);

  const applyUpdate = useCallback((post: CommunityPost) => {
    setPosts((current) =>
      current ? current.map((item) => (item.id === post.id ? post : item)) : current
    );
    setPinned((current) => {
      const without = current.filter((item) => item.id !== post.id);
      return post.pinnedAt && !post.deletedAt ? [post, ...without] : without;
    });
    setQuoted((current) => (current.has(post.id) ? new Map(current).set(post.id, post) : current));
    // Original apagado enquanto alguém responde: o banco recusaria a resposta.
    if (post.deletedAt) setReplyTo((current) => (current?.id === post.id ? null : current));
  }, []);

  const addPost = useCallback(
    (post: CommunityPost, own: boolean) => {
      const element = scrollRef.current;
      const nearBottom =
        !element ||
        element.scrollHeight - element.scrollTop - element.clientHeight < STICK_TO_BOTTOM_PX;
      stickToBottom.current = own || nearBottom;
      if (!own && !nearBottom) setShowNewer(true);
      setPosts((current) => {
        if (!current || current.some((item) => item.id === post.id)) return current;
        return [...current, post];
      });
      setNewIds((current) => new Set(current).add(post.id));
      remember([post]);
      markRead();
    },
    [remember, markRead]
  );

  // Tempo real do canal.
  useEffect(
    () =>
      subscribeToCommunityPosts(channel.areaId, ({ kind, post }) => {
        if (post.channelId !== channel.id) return;
        if (kind === "insert") addPost(post, post.authorId === userId);
        else applyUpdate(post);
      }),
    [channel.areaId, channel.id, userId, addPost, applyUpdate]
  );

  async function loadOlder() {
    if (!posts || posts.length === 0 || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await communityRepository.listPosts(channel.id, {
        before: posts[0]!.createdAt,
      });
      const element = scrollRef.current;
      if (element) {
        restoreScroll.current = { height: element.scrollHeight, top: element.scrollTop };
      }
      setPosts((current) => [...page.posts, ...(current ?? [])]);
      setHasMore(page.hasMore);
      remember(page.posts);
      void loadReactions(page.posts.map((post) => post.id));
    } catch {
      // Mantém o botão para tentar de novo.
    } finally {
      setLoadingOlder(false);
    }
  }

  function scrollToLatest() {
    const element = scrollRef.current;
    setShowNewer(false);
    if (!element) return;
    stickToBottom.current = true;
    element.scrollTo({
      top: element.scrollHeight,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }

  const { actions, dialog } = usePostActions({ applyUpdate, setReactions });

  const muted = !isOwner && isMutedNow(mutedUntil);
  const disabledReason = muted
    ? `Você está silenciado nesta área até ${formatDateTime(mutedUntil!)}.`
    : channel.postPolicy === "creator_only" && !isOwner
      ? `Só ${creatorName} publica em #${channel.name}. Reaja com um emoji.`
      : undefined;

  const startReply = useCallback((post: CommunityPost) => setReplyTo(post), []);
  const cancelReply = useCallback(() => setReplyTo(null), []);
  const jump = useCallback((postId: string) => void jumpTo(postId), [jumpTo]);

  // Apagadas somem do fluxo; a citação delas mostra "Mensagem apagada".
  const visible = posts?.filter((post) => !post.deletedAt) ?? [];
  const ChannelIcon = channel.postPolicy === "creator_only" ? Megaphone : MessagesSquare;

  return (
    <>
      <div className="flex min-h-12 shrink-0 items-center gap-3 border-b border-border px-4 py-2 sm:px-6">
        <ChannelIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <div className="flex min-w-0 flex-1 items-baseline gap-3">
          <h1 className="shrink-0 font-semibold">{channel.name}</h1>
          {channel.description && (
            <p className="text-muted-foreground hidden truncate text-sm sm:block">
              {channel.description}
            </p>
          )}
        </div>
        {pinned.length > 0 && <PinnedPopover pinned={pinned} onOpen={jump} />}
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto"
          onScroll={(event) => {
            const element = event.currentTarget;
            stickToBottom.current =
              element.scrollHeight - element.scrollTop - element.clientHeight < STICK_TO_BOTTOM_PX;
            if (stickToBottom.current) setShowNewer(false);
          }}
        >
          {loadError ? (
            <p className="text-destructive px-6 py-8" role="alert">
              {loadError}
            </p>
          ) : posts === null ? (
            <FeedSkeleton />
          ) : (
            <div className="flex min-h-full flex-col justify-end pt-3 pb-4">
              {hasMore ? (
                <div className="flex justify-center py-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void loadOlder()}
                    disabled={loadingOlder}
                  >
                    {loadingOlder && <Loader2 className="size-4 animate-spin" />}
                    Carregar anteriores
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-2 px-4 pt-8 pb-4 sm:px-6">
                  <span className="bg-secondary text-secondary-foreground flex size-12 items-center justify-center rounded-2xl">
                    <ChannelIcon className="size-5" aria-hidden />
                  </span>
                  <h2 className="text-xl font-semibold">Começo de #{channel.name}</h2>
                  <p className="text-muted-foreground max-w-[60ch]">
                    {channel.description ??
                      (channel.postPolicy === "creator_only"
                        ? "Aqui ficam os avisos do criador."
                        : "Diga oi e puxe o primeiro assunto.")}
                  </p>
                </div>
              )}

              {visible.map((post, index) => {
                const previous = visible[index - 1];
                const showDay = !previous || !isSameDay(previous.createdAt, post.createdAt);
                const unreadHere = post.id === unreadFromId;
                const quotePending = Boolean(post.replyToId && loadingQuotes.has(post.replyToId));
                return (
                  <Fragment key={post.id}>
                    {showDay && (
                      <div className="flex items-center gap-3 px-4 py-3 sm:px-6" role="separator">
                        <span className="h-px flex-1 bg-border" />
                        <span className="text-muted-foreground text-xs font-medium">
                          {formatDayLabel(post.createdAt)}
                        </span>
                        <span className="h-px flex-1 bg-border" />
                      </div>
                    )}
                    {unreadHere && (
                      <div
                        ref={unreadLineRef}
                        className="flex items-center gap-3 px-4 py-1 sm:px-6"
                        role="separator"
                      >
                        <span className="h-px flex-1 bg-destructive" />
                        <span className="text-destructive text-xs font-semibold">
                          Novas mensagens
                        </span>
                      </div>
                    )}
                    <CommunityPostItem
                      post={post}
                      reactions={reactions[post.id] ?? []}
                      grouped={!unreadHere && !startsGroup(previous, post)}
                      quote={
                        post.replyToId && !quotePending
                          ? resolveQuote(post.replyToId, known)
                          : undefined
                      }
                      quotePending={quotePending}
                      isNew={newIds.has(post.id)}
                      highlighted={highlightId === post.id}
                      onReply={
                        canReply({
                          muted,
                          postPolicy: channel.postPolicy,
                          isOwner,
                          deleted: Boolean(post.deletedAt),
                        })
                          ? startReply
                          : undefined
                      }
                      onJumpTo={jump}
                      {...actions}
                    />
                  </Fragment>
                );
              })}
            </div>
          )}
        </div>

        {showNewer && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <Button
              size="sm"
              variant="secondary"
              onClick={scrollToLatest}
              className="animate-in fade-in-0 slide-in-from-bottom-2 pointer-events-auto shadow-elevated-lg duration-200 ease-spring"
            >
              <ArrowDown className="size-4" />
              Ver mais recentes
            </Button>
          </div>
        )}
      </div>

      <CommunityComposer
        channelId={channel.id}
        placeholder={`Conversar em #${channel.name}`}
        disabledReason={disabledReason}
        replyTo={disabledReason ? undefined : (replyTo ?? undefined)}
        onCancelReply={cancelReply}
        onPosted={(post) => addPost(post, true)}
      />
      {dialog}
    </>
  );
}

function PinnedPopover({
  pinned,
  onOpen,
}: {
  pinned: CommunityPost[];
  onOpen: (postId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const { people } = useCommunity();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="shrink-0">
          <Pin className="size-4" />
          {pinned.length === 1 ? "1 fixada" : `${pinned.length} fixadas`}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex max-h-96 w-80 flex-col gap-1 overflow-y-auto p-1.5">
        {pinned.map((post) => (
          <button
            key={post.id}
            type="button"
            onClick={() => {
              setOpen(false);
              onOpen(post.id);
            }}
            className="flex flex-col gap-0.5 rounded-xl px-3 py-2 text-left outline-none transition-colors focus-visible:bg-accent mouse:hover:bg-accent"
          >
            <span className="text-sm font-semibold">
              {people.get(post.authorId)?.name ?? "…"}
            </span>
            <span className="text-muted-foreground line-clamp-2 text-sm">
              {post.body || "Imagem"}
            </span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

function FeedSkeleton() {
  return (
    <div className="flex min-h-full flex-col justify-end gap-6 px-6 py-6" aria-hidden>
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="flex gap-3">
          <span className="bg-muted size-8 shrink-0 animate-pulse rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <span className="bg-muted h-4 w-40 animate-pulse rounded-full" />
            <span className="bg-muted h-4 w-3/4 animate-pulse rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
