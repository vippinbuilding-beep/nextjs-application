"use client";

import {
  Ban,
  Copy,
  CornerUpLeft,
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

import { toast } from "@/lib/toast";
import { COMMUNITY_MUTE_OPTIONS, COMMUNITY_REACTIONS } from "@vippin/core/domain/community";
import type { CommunityPost, CommunityReactionSummary } from "@vippin/core/models/community";
import { Card } from "@vippin/ui/card";
import { cn } from "@vippin/ui/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@vippin/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@vippin/ui/sheet";

export type PostModeration =
  | { action: "mute"; hours: number | null }
  | { action: "remove" };

/** O que o menu ⋯ oferece para este post e o que cada item faz. */
export interface PostMenuConfig {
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

interface PostActionsProps {
  reactions: CommunityReactionSummary[];
  onPickReaction: (emoji: string, active: boolean) => void;
  /** Indefinido quando não dá para responder (silenciado, só avisos). */
  onReply?: () => void;
  /** Indefinido quando o menu não tem nada para esta pessoa. */
  menu?: PostMenuConfig;
}

const barButton =
  "text-muted-foreground flex size-8 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring data-[state=open]:bg-accent data-[state=open]:text-foreground mouse:hover:bg-accent mouse:hover:text-foreground";

/**
 * Barra que flutua no canto da mensagem: reagir, responder e o menu ⋯. Aparece
 * com o mouse em cima ou com o foco do teclado dentro do post (só `opacity`);
 * escondida, não recebe cliques.
 */
export function PostActionsBar({ reactions, onPickReaction, onReply, menu }: PostActionsProps) {
  return (
    <Card
      variant="elevated"
      className={cn(
        "absolute -top-4 right-4 z-10 flex-row gap-0.5 rounded-full p-1",
        "pointer-events-none opacity-0 transition-opacity duration-150",
        "mouse:group-hover/post:pointer-events-auto mouse:group-hover/post:opacity-100",
        "group-focus-within/post:pointer-events-auto group-focus-within/post:opacity-100",
        "has-data-[state=open]:pointer-events-auto has-data-[state=open]:opacity-100"
      )}
    >
      <ReactionPicker reactions={reactions} onPick={onPickReaction} />
      {onReply && (
        <button type="button" aria-label="Responder" title="Responder" onClick={onReply} className={barButton}>
          <CornerUpLeft className="size-4" />
        </button>
      )}
      {menu && <PostMenu menu={menu} />}
    </Card>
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
        <button type="button" aria-label="Reagir" title="Reagir" className={barButton}>
          <SmilePlus className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex gap-1 p-1.5">
        {COMMUNITY_REACTIONS.map((emoji) => {
          const mine = isMine(reactions, emoji);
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
                "interactive-press flex size-9 items-center justify-center rounded-xl text-lg transition-colors mouse:hover:bg-accent",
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

function PostMenu({ menu }: { menu: PostMenuConfig }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Ações do post" title="Mais ações" className={barButton}>
          <MoreHorizontal className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-56 flex-col p-1.5">
        <PostMenuItems menu={menu} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** Itens do menu ⋯, iguais no popover (mouse) e no painel de baixo (toque). */
function PostMenuItems({
  menu,
  onDone,
  large,
}: {
  menu: PostMenuConfig;
  onDone: () => void;
  /** Alvos maiores para o toque. */
  large?: boolean;
}) {
  const [muteOpen, setMuteOpen] = useState(false);
  const { post, isAuthor, isOwner, canPin, canModerate } = menu;

  const run = (fn: () => void) => () => {
    onDone();
    fn();
  };

  const item = cn(
    "flex w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm outline-none transition-colors focus-visible:bg-accent mouse:hover:bg-accent",
    large ? "min-h-12 text-base" : "min-h-10"
  );

  if (muteOpen) {
    return (
      <>
        <p className="text-muted-foreground px-3 py-2 text-sm">Silenciar o autor</p>
        {COMMUNITY_MUTE_OPTIONS.map((option) => (
          <button
            key={option.label}
            type="button"
            className={item}
            onClick={run(() => menu.onModerate({ action: "mute", hours: option.hours }))}
          >
            {option.label}
          </button>
        ))}
      </>
    );
  }

  return (
    <>
      {isAuthor && (
        <button type="button" className={item} onClick={run(menu.onEdit)}>
          <Pencil className="size-4" aria-hidden />
          Editar
        </button>
      )}
      {canPin && (
        <button type="button" className={item} onClick={run(menu.onTogglePin)}>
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
            onClick={run(() => menu.onModerate({ action: "remove" }))}
          >
            <UserMinus className="size-4" aria-hidden />
            Remover da área
          </button>
        </>
      )}
      {(isAuthor || isOwner) && (
        <button type="button" className={cn(item, "text-destructive")} onClick={run(menu.onDelete)}>
          {isAuthor ? <Trash2 className="size-4" aria-hidden /> : <Ban className="size-4" aria-hidden />}
          Apagar
        </button>
      )}
    </>
  );
}

/**
 * Painel de baixo aberto pelo toque longo: emojis, responder, copiar e as
 * ações do menu.
 */
export function PostActionsSheet({
  open,
  onOpenChange,
  body,
  reactions,
  onPickReaction,
  onReply,
  menu,
}: PostActionsProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Texto do post (para copiar). */
  body: string;
}) {
  const close = () => onOpenChange(false);
  const item =
    "flex min-h-12 w-full items-center gap-2.5 rounded-xl px-3 text-left text-base outline-none transition-colors focus-visible:bg-accent";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        aria-describedby={undefined}
        // Editar e responder focam outro campo: não devolve o foco ao fechar.
        onCloseAutoFocus={(event) => event.preventDefault()}
        className="gap-3 p-4"
      >
        <SheetTitle className="sr-only">Ações da mensagem</SheetTitle>
        <div className="flex justify-between gap-1">
          {COMMUNITY_REACTIONS.map((emoji) => {
            const mine = isMine(reactions, emoji);
            return (
              <button
                key={emoji}
                type="button"
                aria-label={`Reagir com ${emoji}`}
                aria-pressed={mine}
                onClick={() => {
                  onPickReaction(emoji, !mine);
                  close();
                }}
                className={cn(
                  "interactive-press flex size-12 items-center justify-center rounded-2xl text-2xl transition-colors",
                  mine ? "bg-accent" : "bg-muted"
                )}
              >
                {emoji}
              </button>
            );
          })}
        </div>
        <div className="flex flex-col">
          {onReply && (
            <button
              type="button"
              className={item}
              onClick={() => {
                close();
                onReply();
              }}
            >
              <CornerUpLeft className="size-4" aria-hidden />
              Responder
            </button>
          )}
          {body && (
            <button
              type="button"
              className={item}
              onClick={() => {
                close();
                navigator.clipboard
                  .writeText(body)
                  .then(() => toast.success("Texto copiado."))
                  .catch(() => toast.error("Não foi possível copiar."));
              }}
            >
              <Copy className="size-4" aria-hidden />
              Copiar texto
            </button>
          )}
          {menu && <PostMenuItems menu={menu} onDone={close} large />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function isMine(reactions: CommunityReactionSummary[], emoji: string): boolean {
  return reactions.some((reaction) => reaction.emoji === emoji && reaction.reactedByMe);
}
