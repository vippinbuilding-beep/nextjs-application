"use client";

import {
  Ban,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  SmilePlus,
  Trash2,
  UserMinus,
  Volume2,
} from "lucide-react";
import { useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  formatDateTime,
  formatPostTime,
  mentionToken,
  splitPostBody,
} from "@/lib/community/format";
import { getCommunityAttachmentUrl } from "@/lib/supabase/storage";
import { toast } from "@/lib/toast";
import {
  COMMUNITY_LIMITS,
  COMMUNITY_MUTE_OPTIONS,
  COMMUNITY_REACTIONS,
} from "@vippin/core/domain/community";
import type {
  CommunityPost,
  CommunityReactionSummary,
} from "@vippin/core/models/community";
import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@vippin/ui/popover";
import { Textarea } from "@vippin/ui/textarea";

export type PostModeration =
  | { action: "mute"; hours: number | null }
  | { action: "remove" };

export interface CommunityPostActions {
  onToggleReaction: (post: CommunityPost, emoji: string, active: boolean) => void;
  onOpenThread?: (post: CommunityPost) => void;
  onEdit: (post: CommunityPost, body: string) => Promise<void>;
  onDelete: (post: CommunityPost) => void;
  onTogglePin?: (post: CommunityPost) => void;
  onModerate: (post: CommunityPost, moderation: PostModeration) => void;
}

interface CommunityPostItemProps extends CommunityPostActions {
  post: CommunityPost;
  reactions: CommunityReactionSummary[];
  /** Chegou depois da lista carregar: entra animado. */
  isNew?: boolean;
  highlighted?: boolean;
  /** Dentro da thread: sem botão de responder. */
  inThread?: boolean;
}

export function CommunityPostItem({
  post,
  reactions,
  isNew,
  highlighted,
  inThread,
  onToggleReaction,
  onOpenThread,
  onEdit,
  onDelete,
  onTogglePin,
  onModerate,
}: CommunityPostItemProps) {
  const { people, userId, isOwner, creatorId } = useCommunity();
  const author = people.get(post.authorId);
  const authorName = author?.name ?? "…";
  const [editing, setEditing] = useState(false);

  if (post.deletedAt) {
    return (
      <article
        id={`post-${post.id}`}
        className="text-muted-foreground flex items-center gap-3 px-4 py-2 text-sm italic sm:px-6"
      >
        <Trash2 className="size-4 shrink-0" aria-hidden />
        Mensagem apagada
        {!inThread && post.replyCount > 0 && onOpenThread && (
          <button
            type="button"
            onClick={() => onOpenThread(post)}
            className="text-link not-italic font-medium hover:underline"
          >
            {replyLabel(post.replyCount)}
          </button>
        )}
      </article>
    );
  }

  const isAuthor = post.authorId === userId;
  const mentionTokens = post.mentions.flatMap((id) => {
    const person = people.get(id);
    return person ? [mentionToken(person)] : [];
  });

  return (
    <article
      id={`post-${post.id}`}
      className={cn(
        "group/post relative flex gap-3 px-4 py-3 transition-colors sm:px-6",
        "hover:bg-accent/40",
        highlighted && "bg-accent/60",
        isNew && "animate-in fade-in-0 slide-in-from-bottom-2 duration-300 ease-spring"
      )}
    >
      <UserAvatar
        userId={post.authorId}
        name={authorName}
        avatarPath={author?.avatarPath}
        avatarUrl={author?.avatarUrl}
        size="sm"
        className="mt-0.5 shrink-0"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <header className="flex flex-wrap items-baseline gap-x-2 pr-10">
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
            {inThread ? formatDateTime(post.createdAt) : formatPostTime(post.createdAt)}
          </time>
          {post.pinnedAt && !inThread && (
            <span className="text-muted-foreground flex items-center gap-1 text-xs">
              <Pin className="size-3" aria-hidden />
              Fixado
            </span>
          )}
        </header>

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
                  : "border-border text-muted-foreground hover:text-foreground"
              )}
            >
              <span aria-hidden>{reaction.emoji}</span>
              <span className="tabular-nums">{reaction.count}</span>
            </button>
          ))}
          <ReactionPicker
            reactions={reactions}
            onPick={(emoji, active) => onToggleReaction(post, emoji, active)}
          />
          {!inThread && onOpenThread && (
            <button
              type="button"
              onClick={() => onOpenThread(post)}
              className={cn(
                "interactive-press flex h-7 items-center gap-1.5 rounded-full px-2 text-sm transition-colors",
                post.replyCount > 0
                  ? "text-link font-medium hover:underline"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <MessageSquare className="size-4" aria-hidden />
              {post.replyCount > 0 ? replyLabel(post.replyCount) : "Responder"}
            </button>
          )}
        </footer>
      </div>

      {!editing && (isAuthor || isOwner) && (
        <PostMenu
          post={post}
          isAuthor={isAuthor}
          isOwner={isOwner}
          canPin={isOwner && !post.parentId && Boolean(onTogglePin)}
          canModerate={isOwner && !isAuthor && post.authorId !== creatorId}
          onEdit={() => setEditing(true)}
          onDelete={() => onDelete(post)}
          onTogglePin={() => onTogglePin?.(post)}
          onModerate={(moderation) => onModerate(post, moderation)}
        />
      )}
    </article>
  );
}

function replyLabel(count: number): string {
  return count === 1 ? "1 resposta" : `${count} respostas`;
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

function ReactionPicker({
  reactions,
  onPick,
}: {
  reactions: CommunityReactionSummary[];
  onPick: (emoji: string, active: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Reagir"
          className="interactive-press text-muted-foreground hover:text-foreground flex size-7 items-center justify-center rounded-full transition-colors"
        >
          <SmilePlus className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex gap-1 p-1.5">
        {COMMUNITY_REACTIONS.map((emoji) => {
          const mine = reactions.some((reaction) => reaction.emoji === emoji && reaction.reactedByMe);
          return (
            <button
              key={emoji}
              type="button"
              aria-label={`Reagir com ${emoji}`}
              aria-pressed={mine}
              onClick={() => {
                onPick(emoji, !mine);
                setOpen(false);
              }}
              className={cn(
                "interactive-press flex size-9 items-center justify-center rounded-xl text-lg transition-colors hover:bg-accent",
                mine && "bg-accent"
              )}
            >
              {emoji}
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}

interface PostMenuProps {
  post: CommunityPost;
  isAuthor: boolean;
  isOwner: boolean;
  canPin: boolean;
  canModerate: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onTogglePin: () => void;
  onModerate: (moderation: PostModeration) => void;
}

function PostMenu({
  post,
  isAuthor,
  isOwner,
  canPin,
  canModerate,
  onEdit,
  onDelete,
  onTogglePin,
  onModerate,
}: PostMenuProps) {
  const [open, setOpen] = useState(false);
  const [muteOpen, setMuteOpen] = useState(false);

  const run = (fn: () => void) => () => {
    setOpen(false);
    setMuteOpen(false);
    fn();
  };

  const item =
    "flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm transition-colors hover:bg-accent outline-none focus-visible:bg-accent";

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setMuteOpen(false);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Ações do post"
          className="text-muted-foreground hover:text-foreground absolute top-2 right-3 flex size-8 items-center justify-center rounded-full transition-[color,opacity] hover:bg-accent focus-visible:opacity-100 data-[state=open]:opacity-100 mouse:opacity-0 mouse:group-hover/post:opacity-100"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-56 flex-col p-1.5">
        {muteOpen ? (
          <>
            <p className="text-muted-foreground px-3 py-2 text-sm">Silenciar o autor</p>
            {COMMUNITY_MUTE_OPTIONS.map((option) => (
              <button
                key={option.label}
                type="button"
                className={item}
                onClick={run(() => onModerate({ action: "mute", hours: option.hours }))}
              >
                {option.label}
              </button>
            ))}
          </>
        ) : (
          <>
            {isAuthor && (
              <button type="button" className={item} onClick={run(onEdit)}>
                <Pencil className="size-4" aria-hidden />
                Editar
              </button>
            )}
            {canPin && (
              <button type="button" className={item} onClick={run(onTogglePin)}>
                {post.pinnedAt ? (
                  <PinOff className="size-4" aria-hidden />
                ) : (
                  <Pin className="size-4" aria-hidden />
                )}
                {post.pinnedAt ? "Desafixar" : "Fixar no canal"}
              </button>
            )}
            {canModerate && (
              <>
                <button type="button" className={item} onClick={() => setMuteOpen(true)}>
                  <Volume2 className="size-4" aria-hidden />
                  Silenciar autor
                </button>
                <button
                  type="button"
                  className={item}
                  onClick={run(() => onModerate({ action: "remove" }))}
                >
                  <UserMinus className="size-4" aria-hidden />
                  Remover da área
                </button>
              </>
            )}
            {(isAuthor || isOwner) && (
              <button
                type="button"
                className={cn(item, "text-destructive")}
                onClick={run(onDelete)}
              >
                {isAuthor ? <Trash2 className="size-4" aria-hidden /> : <Ban className="size-4" aria-hidden />}
                Apagar
              </button>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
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
