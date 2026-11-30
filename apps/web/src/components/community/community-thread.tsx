"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CommunityComposer } from "@/components/community/community-composer";
import { useCommunity } from "@/components/community/community-context";
import { CommunityPostItem } from "@/components/community/community-post";
import { usePostActions, type ReactionsMap } from "@/components/community/use-post-actions";
import { formatDateTime } from "@/lib/community/format";
import { subscribeToCommunityPosts } from "@/lib/community/realtime";
import { isMutedNow } from "@vippin/core/domain/community";
import type { CommunityChannel, CommunityPost } from "@vippin/core/models/community";
import { communityRepository } from "@vippin/supabase/factories/repository-factory";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@vippin/ui/sheet";

interface CommunityThreadProps {
  channel: CommunityChannel;
  /** Id do post aberto (null = fechada). */
  postId: string | null;
  /** O post, se já está carregado na lista do canal. */
  initialPost?: CommunityPost;
  onClose: () => void;
  /** Mudança no post original (lápide, edição) para refletir no canal. */
  onParentChange: (post: CommunityPost) => void;
}

/** Thread em painel lateral: post original, respostas e campo de resposta. */
export function CommunityThread({
  channel,
  postId,
  initialPost,
  onClose,
  onParentChange,
}: CommunityThreadProps) {
  const open = postId !== null;
  // Mantém o conteúdo durante a animação de saída.
  const [shownId, setShownId] = useState(postId);
  useEffect(() => {
    if (postId) setShownId(postId);
  }, [postId]);

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="right" className="w-[min(100%,30rem)] max-w-full">
        <div className="flex flex-col gap-0.5 border-b border-border px-5 py-4 pr-14">
          <SheetTitle>Thread</SheetTitle>
          <SheetDescription>#{channel.name}</SheetDescription>
        </div>
        {shownId && (
          <ThreadBody
            key={shownId}
            channel={channel}
            postId={shownId}
            initialPost={initialPost?.id === shownId ? initialPost : undefined}
            onParentChange={onParentChange}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function ThreadBody({
  channel,
  postId,
  initialPost,
  onParentChange,
}: {
  channel: CommunityChannel;
  postId: string;
  initialPost?: CommunityPost;
  onParentChange: (post: CommunityPost) => void;
}) {
  const { areaId, userId, isOwner, mutedUntil, ensurePeople } = useCommunity();
  const [parent, setParent] = useState<CommunityPost | null | undefined>(initialPost);
  const [replies, setReplies] = useState<CommunityPost[] | null>(null);
  const [reactions, setReactions] = useState<ReactionsMap>({});
  const [newIds, setNewIds] = useState<Set<string>>(() => new Set());
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => {
      const element = scrollRef.current;
      if (element) element.scrollTop = element.scrollHeight;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedParent, loadedReplies] = await Promise.all([
          communityRepository.getPost(postId),
          communityRepository.listReplies(postId),
        ]);
        if (cancelled) return;
        setParent(loadedParent);
        setReplies(loadedReplies);
        const all = [...(loadedParent ? [loadedParent] : []), ...loadedReplies];
        ensurePeople(all.flatMap((post) => [post.authorId, ...post.mentions]));
        const map = await communityRepository.listReactions(
          all.map((post) => post.id),
          userId
        );
        if (!cancelled) setReactions(map);
        scrollToEnd();
      } catch {
        if (!cancelled) {
          setParent(null);
          setReplies([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [postId, userId, ensurePeople, scrollToEnd]);

  const applyUpdate = useCallback(
    (post: CommunityPost) => {
      if (post.id === postId) {
        setParent(post);
        onParentChange(post);
        return;
      }
      setReplies((current) =>
        current ? current.map((item) => (item.id === post.id ? post : item)) : current
      );
    },
    [postId, onParentChange]
  );

  const addReply = useCallback(
    (post: CommunityPost) => {
      setReplies((current) => {
        if (!current || current.some((item) => item.id === post.id)) return current;
        return [...current, post];
      });
      setNewIds((current) => new Set(current).add(post.id));
      ensurePeople([post.authorId, ...post.mentions]);
      scrollToEnd();
    },
    [ensurePeople, scrollToEnd]
  );

  useEffect(
    () =>
      subscribeToCommunityPosts(areaId, ({ kind, post }) => {
        if (kind === "insert" && post.parentId === postId) addReply(post);
        if (kind === "update" && (post.id === postId || post.parentId === postId)) {
          // O canal já recebe o UPDATE do post original pelo próprio listener.
          if (post.id === postId) setParent(post);
          else applyUpdate(post);
        }
      }),
    [areaId, postId, addReply, applyUpdate]
  );

  const { actions, dialog } = usePostActions({ applyUpdate, setReactions });

  const muted = !isOwner && isMutedNow(mutedUntil);
  const disabledReason = parent?.deletedAt
    ? "Esta mensagem foi apagada. Não dá para responder."
    : muted
      ? `Você está silenciado nesta área até ${formatDateTime(mutedUntil!)}.`
      : undefined;

  return (
    <>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto py-2">
        {parent === undefined || replies === null ? (
          <ThreadSkeleton />
        ) : parent === null ? (
          <p className="text-muted-foreground px-6 py-8">Essa mensagem não está mais disponível.</p>
        ) : (
          <>
            <CommunityPostItem
              post={parent}
              reactions={reactions[parent.id] ?? []}
              inThread
              {...actions}
              onTogglePin={isOwner ? actions.onTogglePin : undefined}
            />
            <p className="text-muted-foreground px-4 py-2 text-sm sm:px-6">
              {replies.length === 0
                ? "Nenhuma resposta ainda."
                : replies.length === 1
                  ? "1 resposta"
                  : `${replies.length} respostas`}
            </p>
            <div className="border-t border-border pt-1">
              {replies.map((reply) => (
                <CommunityPostItem
                  key={reply.id}
                  post={reply}
                  reactions={reactions[reply.id] ?? []}
                  isNew={newIds.has(reply.id)}
                  inThread
                  {...actions}
                  onTogglePin={undefined}
                />
              ))}
            </div>
          </>
        )}
      </div>
      {parent && (
        <CommunityComposer
          channelId={channel.id}
          parentId={parent.id}
          placeholder="Responder na thread"
          disabledReason={disabledReason}
          onPosted={addReply}
        />
      )}
      {dialog}
    </>
  );
}

function ThreadSkeleton() {
  return (
    <div className="flex flex-col gap-5 px-6 py-4" aria-hidden>
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex gap-3">
          <span className="bg-muted size-8 shrink-0 animate-pulse rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <span className="bg-muted h-4 w-1/3 animate-pulse rounded-full" />
            <span className="bg-muted h-4 w-4/5 animate-pulse rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
