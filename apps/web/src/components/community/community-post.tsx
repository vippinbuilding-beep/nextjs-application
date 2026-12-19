"use client";

import { Pin } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";

import { useCommunity } from "@/components/community/community-context";
import {
  PostActionsBar,
  PostActionsSheet,
  type PostMenuConfig,
  type PostModeration,
} from "@/components/community/post-actions-bar";
import { PostQuote } from "@/components/community/post-quote";
import { UserAvatar } from "@/components/ui/user-avatar";
import type { QuoteState } from "@/lib/community/feed";
import {
  formatDateTime,
  formatPostTime,
  mentionToken,
  splitPostBody,
} from "@/lib/community/format";
import { getCommunityAttachmentUrl } from "@/lib/supabase/storage";
import { toast } from "@/lib/toast";
import { COMMUNITY_LIMITS } from "@vippin/core/domain/community";
import type {
  CommunityPost,
  CommunityReactionSummary,
} from "@vippin/core/models/community";
import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";
import { Textarea } from "@vippin/ui/textarea";

/** Toque longo que abre o painel de ações. */
const LONG_PRESS_MS = 400;
/** Dedo que anda mais que isso está rolando, não segurando. */
const LONG_PRESS_SLOP_PX = 8;

export interface CommunityPostActions {
  onToggleReaction: (post: CommunityPost, emoji: string, active: boolean) => void;
  onEdit: (post: CommunityPost, body: string) => Promise<void>;
  onDelete: (post: CommunityPost) => void;
  onTogglePin?: (post: CommunityPost) => void;
  onModerate: (post: CommunityPost, moderation: PostModeration) => void;
}

interface CommunityPostItemProps extends CommunityPostActions {
  post: CommunityPost;
  reactions: CommunityReactionSummary[];
  /** Continua o grupo do post anterior: sem avatar e nome. */
  grouped: boolean;
  /** Mensagem citada, quando o post é uma resposta. */
  quote?: QuoteState;
  /** A original citada ainda está sendo buscada (reserva a linha). */
  quotePending?: boolean;
  /** Chegou depois da lista carregar: entra animado. */
  isNew?: boolean;
  highlighted?: boolean;
  /** Indefinido quando a pessoa não pode responder aqui. */
  onReply?: (post: CommunityPost) => void;
  onJumpTo?: (postId: string) => void;
}

export function CommunityPostItem({
  post,
  reactions,
  grouped,
  quote,
  quotePending,
  isNew,
  highlighted,
  onReply,
  onJumpTo,
  onToggleReaction,
  onEdit,
  onDelete,
  onTogglePin,
  onModerate,
}: CommunityPostItemProps) {
  const { people, userId, isOwner, creatorId } = useCommunity();
  const author = people.get(post.authorId);
  const authorName = author?.name ?? "…";
  const [editing, setEditing] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Toque longo: só com o dedo; anda > 8 px ou solta antes = cancela.
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const pressed = useRef(false);
  const cancelPress = () => {
    if (!press.current) return;
    window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => cancelPress, []);

  // A lista do canal já esconde as apagadas.
  if (post.deletedAt) return null;

  const isAuthor = post.authorId === userId;
  const mentionTokens = post.mentions.flatMap((id) => {
    const person = people.get(id);
    return person ? [mentionToken(person)] : [];
  });

  const menu: PostMenuConfig | undefined =
    isAuthor || isOwner
      ? {
          post,
          isAuthor,
          isOwner,
          canPin: isOwner && Boolean(onTogglePin),
          canModerate: isOwner && !isAuthor && post.authorId !== creatorId,
          onEdit: () => setEditing(true),
          onDelete: () => onDelete(post),
          onTogglePin: () => onTogglePin?.(post),
          onModerate: (moderation) => onModerate(post, moderation),
        }
      : undefined;
  const pickReaction = (emoji: string, active: boolean) => onToggleReaction(post, emoji, active);
  const reply = onReply ? () => onReply(post) : undefined;

  function startPress(event: PointerEvent<HTMLElement>) {
    pressed.current = false;
    if (event.pointerType !== "touch" || editing) return;
    if ((event.target as Element).closest("a, button, textarea, input")) return;
    cancelPress();
    const timer = window.setTimeout(() => {
      press.current = null;
      pressed.current = true;
      setSheetOpen(true);
    }, LONG_PRESS_MS);
    press.current = { timer, x: event.clientX, y: event.clientY };
  }

  function movePress(event: PointerEvent<HTMLElement>) {
    const start = press.current;
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS_SLOP_PX) {
      cancelPress();
    }
  }

  return (
    <article
      id={`post-${post.id}`}
      onPointerDown={startPress}
      onPointerMove={movePress}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onContextMenu={(event) => {
        // O menu do sistema brigaria com o painel aberto pelo toque longo.
        if (pressed.current || press.current) event.preventDefault();
      }}
      className={cn(
        "group/post relative flex flex-col gap-1 px-4 transition-colors sm:px-6 pointer-coarse:select-none",
        grouped ? "py-0.5" : "pt-3 pb-0.5",
        "mouse:hover:bg-accent/40",
        highlighted && "bg-accent/60",
        isNew && "animate-in fade-in-0 slide-in-from-bottom-2 duration-300 ease-spring"
      )}
    >
      {quotePending ? (
        <div className="flex h-5 items-center pl-11" aria-hidden>
          <span className="bg-muted h-3 w-48 animate-pulse rounded-full" />
        </div>
      ) : (
        quote && (
          <div className="pl-11">
            <PostQuote quote={quote} onJumpTo={onJumpTo} />
          </div>
        )
      )}
      <div className="flex gap-3">
        {grouped ? (
          <time
            dateTime={post.createdAt.toISOString()}
            title={formatDateTime(post.createdAt)}
            className="text-muted-foreground w-8 shrink-0 pt-1 text-right text-xs tabular-nums opacity-0 transition-opacity mouse:group-hover/post:opacity-100 group-focus-within/post:opacity-100"
          >
            {formatPostTime(post.createdAt)}
          </time>
        ) : (
          <UserAvatar
            userId={post.authorId}
            name={authorName}
            avatarPath={author?.avatarPath}
            avatarUrl={author?.avatarUrl}
            size="sm"
            className="mt-0.5 shrink-0"
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {!grouped && (
            <header className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{authorName}</span>
              {post.authorId === creatorId && (
                <span className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs font-medium">
                  Criador
                </span>
              )}
              <time
                dateTime={post.createdAt.toISOString()}
                title={formatDateTime(post.createdAt)}
                className="text-muted-foreground text-xs"
              >
                {formatPostTime(post.createdAt)}
              </time>
              {post.pinnedAt && (
                <span className="text-muted-foreground flex items-center gap-1 text-xs">
                  <Pin className="size-3" aria-hidden />
                  Fixado
                </span>
              )}
            </header>
          )}

          {editing ? (
            <EditForm
              initial={post.body}
              onCancel={() => setEditing(false)}
              onSave={async (body) => {
                await onEdit(post, body);
                setEditing(false);
              }}
            />
          ) : (
            post.body && (
              <p className="max-w-[70ch] whitespace-pre-wrap break-words leading-relaxed">
                {splitPostBody(post.body, mentionTokens).map((part, index) =>
                  part.kind === "link" ? (
                    <a
                      key={index}
                      href={part.value}
                      target="_blank"
                      rel="noopener noreferrer nofollow ugc"
                      className="text-link break-all hover:underline"
                    >
                      {part.value}
                    </a>
                  ) : part.kind === "mention" ? (
                    <span key={index} className="text-link bg-link/10 rounded px-0.5 font-medium">
                      {part.value}
                    </span>
                  ) : (
                    <span key={index}>{part.value}</span>
                  )
                )}
                {post.editedAt && (
                  <span className="text-muted-foreground ml-1 text-xs">(editado)</span>
                )}
              </p>
            )
          )}

          {post.attachments.length > 0 && <Attachments post={post} />}

          {reactions.length > 0 && (
            <footer className="flex flex-wrap items-center gap-1.5 pt-1">
              {reactions.map((reaction) => (
                <button
                  key={reaction.emoji}
                  type="button"
                  onClick={() => onToggleReaction(post, reaction.emoji, !reaction.reactedByMe)}
                  aria-pressed={reaction.reactedByMe}
                  aria-label={`${reaction.emoji} ${reaction.count}`}
                  className={cn(
                    "interactive-press flex h-7 items-center gap-1 rounded-full border px-2 text-sm transition-colors",
                    reaction.reactedByMe
                      ? "border-ring bg-link/10 text-foreground"
                      : "border-border text-muted-foreground mouse:hover:text-foreground"
                  )}
                >
                  <span aria-hidden>{reaction.emoji}</span>
                  <span className="tabular-nums">{reaction.count}</span>
                </button>
              ))}
            </footer>
          )}
        </div>
      </div>

      {!editing && (
        <PostActionsBar
          reactions={reactions}
          onPickReaction={pickReaction}
          onReply={reply}
          menu={menu}
        />
      )}
      <PostActionsSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        body={post.body}
        reactions={reactions}
        onPickReaction={pickReaction}
        onReply={reply}
        menu={menu}
      />
    </article>
  );
}

function Attachments({ post }: { post: CommunityPost }) {
  const single = post.attachments.length === 1;
  return (
    <div className={cn("grid max-w-xl gap-2 pt-1", single ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-3")}>
      {post.attachments.map((attachment) => {
        const url = getCommunityAttachmentUrl(attachment.path);
        const ratio =
          single && attachment.width && attachment.height
            ? `${attachment.width} / ${attachment.height}`
            : "1 / 1";
        return (
          <a
            key={attachment.path}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-muted block overflow-hidden rounded-2xl outline-none focus-visible:ring-4 focus-visible:ring-ring/30"
            style={{ aspectRatio: ratio, maxHeight: single ? "24rem" : undefined }}
          >
            {/* Signed URL curta atrás de uma rota com sessão: sem otimizador. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              alt=""
              loading="lazy"
              decoding="async"
              width={attachment.width}
              height={attachment.height}
              className={cn("size-full", single ? "object-contain" : "object-cover")}
            />
          </a>
        );
      })}
    </div>
  );
}

function EditForm({
  initial,
  onCancel,
  onSave,
}: {
  initial: string;
  onCancel: () => void;
  onSave: (body: string) => Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const tooLong = value.length > COMMUNITY_LIMITS.postBodyMax;

  async function save() {
    if (!value.trim() || tooLong) return;
    setSaving(true);
    try {
      await onSave(value);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Textarea
        value={value}
        onChange={(event) => setValue(event.target.value)}
        autoFocus
        aria-invalid={tooLong || undefined}
        className="min-h-20"
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void save();
        }}
      />
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void save()} disabled={saving || !value.trim() || tooLong}>
          Salvar
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
