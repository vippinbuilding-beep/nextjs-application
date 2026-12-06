"use client";

import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from "react";

import { useCommunity } from "@/components/community/community-context";
import type { CommunityPostActions, PostModeration } from "@/components/community/community-post";
import { formatDateTime } from "@/lib/community/format";
import { toast } from "@/lib/toast";
import { muteUntilFromHours } from "@vippin/core/domain/community";
import type { CommunityPost, CommunityReactionSummary } from "@vippin/core/models/community";
import { communityRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@vippin/ui/dialog";

export type ReactionsMap = Record<string, CommunityReactionSummary[]>;

interface Confirmation {
  title: string;
  description: string;
  confirmLabel: string;
  run: () => Promise<void>;
}

/** Aplica a troca de reação no mapa local (otimista). */
export function applyReaction(
  map: ReactionsMap,
  postId: string,
  emoji: string,
  active: boolean
): ReactionsMap {
  const list = [...(map[postId] ?? [])];
  const index = list.findIndex((item) => item.emoji === emoji);
  const current = index >= 0 ? list[index]! : { emoji, count: 0, reactedByMe: false };
  if (current.reactedByMe === active) return map;

  const next = { ...current, count: current.count + (active ? 1 : -1), reactedByMe: active };
  if (index >= 0) {
    if (next.count <= 0) list.splice(index, 1);
    else list[index] = next;
  } else if (next.count > 0) {
    list.push(next);
  }
  return { ...map, [postId]: list };
}

/**
 * Ações sobre um post (reagir, editar, apagar, fixar, moderar), iguais no
 * canal e na thread. `applyUpdate` reflete a mudança na lista na hora; o
 * Realtime confirma depois para os outros.
 */
export function usePostActions({
  applyUpdate,
  setReactions,
  onOpenThread,
}: {
  applyUpdate: (post: CommunityPost) => void;
  setReactions: Dispatch<SetStateAction<ReactionsMap>>;
  onOpenThread?: (post: CommunityPost) => void;
}) {
  const { areaId, userId, people } = useCommunity();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [confirmKey, setConfirmKey] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const ask = useCallback((next: Confirmation) => {
    setConfirmation(next);
    setConfirmKey((key) => key + 1);
    setConfirmOpen(true);
  }, []);

  const actions = useMemo<CommunityPostActions>(
    () => ({
      onOpenThread,
      onToggleReaction: (post, emoji, active) => {
        setReactions((map) => applyReaction(map, post.id, emoji, active));
        communityRepository.setReaction(post.id, userId, emoji, active).catch((err: unknown) => {
          setReactions((map) => applyReaction(map, post.id, emoji, !active));
          toast.error(err instanceof Error ? err.message : "Não foi possível reagir.");
        });
      },
      onEdit: async (post, body) => {
        await communityRepository.editPost(post.id, body);
        applyUpdate({ ...post, body: body.trim(), editedAt: new Date() });
      },
      onDelete: (post) => {
        const own = post.authorId === userId;
        ask({
          title: "Apagar mensagem?",
          description: own
            ? "Ela some para todos os membros. Não dá para desfazer."
            : "A mensagem some para todos os membros, e o autor não pode desfazer.",
          confirmLabel: "Apagar",
          run: async () => {
            await communityRepository.deletePost(post.id);
            applyUpdate({
              ...post,
              body: "",
              attachments: [],
              mentions: [],
              pinnedAt: undefined,
              deletedAt: new Date(),
            });
            toast.success("Mensagem apagada.");
          },
        });
      },
      onTogglePin: (post) => {
        const pinned = !post.pinnedAt;
        communityRepository
          .setPinned(post.id, pinned)
          .then(() => {
            applyUpdate({ ...post, pinnedAt: pinned ? new Date() : undefined });
            toast.success(pinned ? "Mensagem fixada." : "Mensagem desafixada.");
          })
          .catch((err: unknown) => {
            toast.error(err instanceof Error ? err.message : "Não foi possível fixar.");
          });
      },
      onModerate: (post, moderation: PostModeration) => {
        const name = people.get(post.authorId)?.name ?? "Este membro";
        if (moderation.action === "mute") {
          const until = muteUntilFromHours(moderation.hours);
          communityRepository
            .moderateMember(areaId, post.authorId, { action: "mute", until })
            .then(() => {
              toast.success(
                moderation.hours === null
                  ? `${name} não pode mais publicar até você desfazer no painel.`
                  : `${name} não pode publicar até ${formatDateTime(until)}.`
              );
            })
            .catch((err: unknown) => {
              toast.error(err instanceof Error ? err.message : "Não foi possível silenciar.");
            });
          return;
        }
        ask({
          title: `Remover ${name} da área?`,
          description:
            "A pessoa perde o acesso aos canais na hora. As mensagens dela continuam. Você pode devolver o acesso no painel.",
          confirmLabel: "Remover",
          run: async () => {
            await communityRepository.moderateMember(areaId, post.authorId, { action: "remove" });
            toast.success(`${name} foi removido da área.`);
          },
        });
      },
    }),
    [applyUpdate, setReactions, onOpenThread, userId, areaId, people, ask]
  );

  const dialog = (
    <Dialog open={confirmOpen} onOpenChange={(open) => !busy && setConfirmOpen(open)}>
      <DialogContent key={confirmKey}>
        <DialogHeader>
          <DialogTitle>{confirmation?.title}</DialogTitle>
          <DialogDescription>{confirmation?.description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={busy}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              if (!confirmation) return;
              setBusy(true);
              try {
                await confirmation.run();
                setConfirmOpen(false);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Não deu certo. Tente de novo.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmation?.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { actions, dialog };
}
