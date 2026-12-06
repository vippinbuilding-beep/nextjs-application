"use client";

import { Loader2, Megaphone, MessagesSquare, Pin } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { CommunityComposer } from "@/components/community/community-composer";
import { useCommunity } from "@/components/community/community-context";
import { CommunityPostItem } from "@/components/community/community-post";
import { CommunityThread } from "@/components/community/community-thread";
import { usePostActions, type ReactionsMap } from "@/components/community/use-post-actions";
import { formatDateTime, formatDayLabel, isSameDay } from "@/lib/community/format";
import { subscribeToCommunityPosts } from "@/lib/community/realtime";
import { isMutedNow } from "@vippin/core/domain/community";
import type { CommunityChannel, CommunityPost } from "@vippin/core/models/community";
import { communityRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@vippin/ui/popover";

/** Distância do fim (px) em que ainda seguimos as mensagens novas. */
const STICK_TO_BOTTOM_PX = 160;

export function CommunityChannelView({ channelName }: { channelName: string }) {
  const { channels } = useCommunity();
  const channel = channels.find((item) => item.name === channelName);
  // O shell redireciona para o primeiro canal quando o nome não existe.
  if (!channel) return null;
  return <ChannelFeed key={channel.id} channel={channel} />;
}

function ChannelFeed({ channel }: { channel: CommunityChannel }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const threadId = searchParams.get("thread");
  const focusPostId = searchParams.get("post");

  const { userId, isOwner, mutedUntil, ensurePeople, setActiveChannelId } = useCommunity();
  const [posts, setPosts] = useState<CommunityPost[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pinned, setPinned] = useState<CommunityPost[]>([]);
  const [reactions, setReactions] = useState<ReactionsMap>({});
  const [newIds, setNewIds] = useState<Set<string>>(() => new Set());
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const restoreScroll = useRef<{ height: number; top: number } | null>(null);
  const stickToBottom = useRef(true);

  const markRead = useCallback(() => {
    void communityRepository.markRead(channel.id, userId).catch(() => undefined);
  }, [channel.id, userId]);

  useEffect(() => {
    setActiveChannelId(channel.id);
    return () => setActiveChannelId(null);
  }, [channel.id, setActiveChannelId]);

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

  // Carga inicial.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [page, pinnedPosts] = await Promise.all([
          communityRepository.listPosts(channel.id),
          communityRepository.listPinned(channel.id),
        ]);
        if (cancelled) return;
        stickToBottom.current = true;
        setPosts(page.posts);
        setHasMore(page.hasMore);
        setPinned(pinnedPosts);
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
  }, [channel.id, remember, loadReactions, markRead]);

  // Rolagem: começa no fim; ao carregar antigas, mantém a posição.
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element || !posts) return;
    if (restoreScroll.current) {
      const { height, top } = restoreScroll.current;
      element.scrollTop = element.scrollHeight - height + top;
      restoreScroll.current = null;
      return;
    }
    if (stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [posts]);

  // `?post=`: rola até o post (ou abre como thread se não está carregado).
  useEffect(() => {
    if (!posts || !focusPostId) return;
    const target = document.getElementById(`post-${focusPostId}`);
    if (target) {
      stickToBottom.current = false;
      target.scrollIntoView({ block: "center" });
      setHighlightId(focusPostId);
      const timer = window.setTimeout(() => setHighlightId(null), 2400);
      return () => window.clearTimeout(timer);
    }
    router.replace(`${pathname}?thread=${focusPostId}`, { scroll: false });
  }, [posts, focusPostId, pathname, router]);

  const applyUpdate = useCallback((post: CommunityPost) => {
    setPosts((current) =>
      current ? current.map((item) => (item.id === post.id ? post : item)) : current
    );
    setPinned((current) => {
      const without = current.filter((item) => item.id !== post.id);
      return post.pinnedAt && !post.deletedAt ? [post, ...without] : without;
    });
  }, []);

  const addPost = useCallback(
    (post: CommunityPost, own: boolean) => {
      const element = scrollRef.current;
      stickToBottom.current =
        own ||
        !element ||
        element.scrollHeight - element.scrollTop - element.clientHeight < STICK_TO_BOTTOM_PX;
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
        if (post.channelId !== channel.id || post.parentId) return;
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

  const openThread = useCallback(
    (post: CommunityPost) => {
      router.replace(`${pathname}?thread=${post.id}`, { scroll: false });
    },
    [pathname, router]
  );

  const closeThread = useCallback(() => {
    router.replace(pathname, { scroll: false });
  }, [pathname, router]);

  const { actions, dialog } = usePostActions({
    applyUpdate,
    setReactions,
    onOpenThread: openThread,
  });

  const muted = !isOwner && isMutedNow(mutedUntil);
  const disabledReason = muted
    ? `Você está silenciado nesta área até ${formatDateTime(mutedUntil!)}.`
    : channel.postPolicy === "creator_only" && !isOwner
      ? `Só o criador publica em #${channel.name}. Você pode responder nas threads.`
      : undefined;

  // Lápide sem respostas some da lista.
  const visible = posts?.filter((post) => !post.deletedAt || post.replyCount > 0) ?? [];
  const threadPost = posts?.find((post) => post.id === threadId);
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
        {pinned.length > 0 && (
          <PinnedPopover pinned={pinned} onOpen={openThread} />
        )}
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(event) => {
          const element = event.currentTarget;
          stickToBottom.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < STICK_TO_BOTTOM_PX;
        }}
      >
        {loadError ? (
          <p className="text-destructive px-6 py-8" role="alert">
            {loadError}
          </p>
        ) : posts === null ? (
          <FeedSkeleton />
        ) : (
          <div className="flex min-h-full flex-col justify-end py-3">
            {hasMore ? (
              <div className="flex justify-center py-3">
                <Button variant="outline" size="sm" onClick={() => void loadOlder()} disabled={loadingOlder}>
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
                  <CommunityPostItem
                    post={post}
                    reactions={reactions[post.id] ?? []}
                    isNew={newIds.has(post.id)}
                    highlighted={highlightId === post.id}
                    {...actions}
                  />
                </Fragment>
              );
            })}
          </div>
        )}
      </div>

      <CommunityComposer
        channelId={channel.id}
        placeholder={`Conversar em #${channel.name}`}
        disabledReason={disabledReason}
        onPosted={(post) => addPost(post, true)}
      />

      <CommunityThread
        channel={channel}
        postId={threadId}
        initialPost={threadPost}
        onClose={closeThread}
        onParentChange={applyUpdate}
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
  onOpen: (post: CommunityPost) => void;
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
              onOpen(post);
            }}
            className="flex flex-col gap-0.5 rounded-xl px-3 py-2 text-left transition-colors hover:bg-accent"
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
