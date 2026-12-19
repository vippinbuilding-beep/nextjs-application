"use client";

import {
  ArrowDown,
  ArrowUp,
  Lock,
  Megaphone,
  MessagesSquare,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { toast } from "@/lib/toast";
import {
  COMMUNITY_LIMITS,
  normalizeChannelName,
  normalizeChannelEmoji,
  CHANNEL_EMOJI_SUGGESTIONS,
  validateChannelName,
} from "@vippin/core/domain/community";
import type { CommunityChannel, CommunityPostPolicy } from "@vippin/core/models/community";
import type { MemberPlan } from "@vippin/core/models/member-area";
import { communityRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@vippin/ui/dialog";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { useFlipList } from "@vippin/ui/lib/flip-list";
import { cn } from "@vippin/ui/lib/utils";
import { Section } from "@vippin/ui/page-shell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@vippin/ui/select";

interface CommunityChannelsEditorProps {
  areaId: string;
  plans: MemberPlan[];
}

/** `key` muda só ao abrir, para a saída do Radix animar com o conteúdo antigo. */
type DialogState =
  | { open: boolean; mode: "edit"; channel: CommunityChannel | null; key: number }
  | { open: boolean; mode: "delete"; channel: CommunityChannel; key: number };

const POLICY_LABELS: Record<CommunityPostPolicy, string> = {
  members: "Todos publicam",
  creator_only: "Só você publica",
};

/** Canais da comunidade no painel: criar, editar, apagar e ordenar. */
export function CommunityChannelsEditor({ areaId, plans }: CommunityChannelsEditorProps) {
  const [channels, setChannels] = useState<CommunityChannel[] | null>(null);
  const [dialog, setDialog] = useState<DialogState>({
    open: false,
    mode: "edit",
    channel: null,
    key: 0,
  });
  const [reordering, setReordering] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const captureFlip = useFlipList(listRef);

  const load = useCallback(async () => {
    try {
      setChannels(await communityRepository.listChannels(areaId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível carregar os canais.");
      setChannels([]);
    }
  }, [areaId]);

  useEffect(() => {
    void load();
  }, [load]);

  const closeDialog = () => setDialog((current) => ({ ...current, open: false }));
  const planName = (id: string) => plans.find((plan) => plan.id === id)?.name ?? "Plano";

  async function move(index: number, delta: -1 | 1) {
    if (!channels) return;
    const target = index + delta;
    if (target < 0 || target >= channels.length) return;
    const next = [...channels];
    [next[index], next[target]] = [next[target]!, next[index]!];
    captureFlip();
    setChannels(next);
    setReordering(true);
    try {
      await communityRepository.reorderChannels(next.map((channel) => channel.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível reordenar.");
      await load();
    } finally {
      setReordering(false);
    }
  }

  const canCreate = (channels?.length ?? 0) < COMMUNITY_LIMITS.maxChannels;

  return (
    <Section
      id="canais"
      className="scroll-mt-8"
      title="Canais"
      description="Os canais da comunidade. Em #avisos só você publica e os membros reagem com emoji; nos outros, todo mundo conversa."
      action={
        <Button
          type="button"
          variant="outline"
          disabled={!channels || !canCreate}
          onClick={() =>
            setDialog((current) => ({ open: true, mode: "edit", channel: null, key: current.key + 1 }))
          }
        >
          <Plus className="size-4" />
          Novo canal
        </Button>
      }
    >
      {channels === null ? (
        <p className="text-muted-foreground text-sm">Carregando canais...</p>
      ) : channels.length === 0 ? (
        <p className="text-muted-foreground">Nenhum canal ainda.</p>
      ) : (
        <Card variant="outline" className="gap-0 py-0">
          <ul ref={listRef} className="divide-border divide-y">
            {channels.map((channel, index) => {
              const Icon = channel.postPolicy === "creator_only" ? Megaphone : MessagesSquare;
              return (
                <li
                  key={channel.id}
                  data-flip-id={channel.id}
                  className="bg-card flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-4"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <Icon className="text-muted-foreground mt-1 size-4 shrink-0" aria-hidden />
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <p className="truncate font-medium">
                        #{channel.emoji ? `${channel.emoji} ` : ""}{channel.name}
                      </p>
                      <p className="text-muted-foreground text-sm">
                        {POLICY_LABELS[channel.postPolicy]}
                      </p>
                      {channel.planIds && (
                        <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
                          <Lock className="size-3.5 shrink-0" aria-hidden />
                          <span className="truncate">
                            {channel.planIds.map(planName).join(", ")}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-9"
                      aria-label={`Subir #${channel.name}`}
                      disabled={index === 0 || reordering}
                      onClick={() => void move(index, -1)}
                    >
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-9"
                      aria-label={`Descer #${channel.name}`}
                      disabled={index === channels.length - 1 || reordering}
                      onClick={() => void move(index, 1)}
                    >
                      <ArrowDown className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-9"
                      aria-label={`Editar #${channel.name}`}
                      onClick={() =>
                        setDialog((current) => ({
                          open: true,
                          mode: "edit",
                          channel,
                          key: current.key + 1,
                        }))
                      }
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-destructive size-9"
                      aria-label={`Apagar #${channel.name}`}
                      onClick={() =>
                        setDialog((current) => ({
                          open: true,
                          mode: "delete",
                          channel,
                          key: current.key + 1,
                        }))
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Dialog open={dialog.open} onOpenChange={(open) => !open && closeDialog()}>
        {dialog.mode === "edit" ? (
          <ChannelFormDialog
            key={dialog.key}
            areaId={areaId}
            channel={dialog.channel}
            plans={plans}
            onDone={async () => {
              closeDialog();
              await load();
            }}
          />
        ) : (
          <DeleteChannelDialog
            key={dialog.key}
            channel={dialog.channel}
            onCancel={closeDialog}
            onDone={async () => {
              closeDialog();
              await load();
            }}
          />
        )}
      </Dialog>
    </Section>
  );
}

function ChannelFormDialog({
  areaId,
  channel,
  plans,
  onDone,
}: {
  areaId: string;
  channel: CommunityChannel | null;
  plans: MemberPlan[];
  onDone: () => Promise<void>;
}) {
  const [name, setName] = useState(channel?.name ?? "");
  const [emoji, setEmoji] = useState(channel?.emoji ?? "");
  const [description, setDescription] = useState(channel?.description ?? "");
  const [postPolicy, setPostPolicy] = useState<CommunityPostPolicy>(
    channel?.postPolicy ?? "members"
  );
  const [restricted, setRestricted] = useState(Boolean(channel?.planIds));
  const [planIds, setPlanIds] = useState<string[]>(channel?.planIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Arquivados aparecem só se já estavam marcados (o membro antigo mantém o plano).
  const selectablePlans = plans.filter((plan) => plan.isActive || planIds.includes(plan.id));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const normalized = normalizeChannelName(name);
    const nameError = validateChannelName(normalized);
    if (nameError) {
      setError(nameError);
      return;
    }
    if (restricted && planIds.length === 0) {
      setError("Escolha pelo menos um plano, ou libere para todos.");
      return;
    }

    setSaving(true);
    setError(null);
    const data = {
      name: normalized,
      emoji: normalizeChannelEmoji(emoji) || null,
      description,
      postPolicy,
      planIds: restricted ? planIds : null,
    };
    try {
      if (channel) await communityRepository.updateChannel(channel.id, data);
      else await communityRepository.createChannel(areaId, data);
      toast.success(channel ? "Canal salvo." : "Canal criado.");
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar o canal.");
      setSaving(false);
    }
  }

  return (
    <DialogContent>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        <DialogHeader>
          <DialogTitle>{channel ? "Editar canal" : "Novo canal"}</DialogTitle>
          <DialogDescription>
            O nome vira o endereço do canal, sem acento nem espaço.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Label htmlFor="channel-name">Nome</Label>
          <Input
            id="channel-name"
            value={name}
            maxLength={COMMUNITY_LIMITS.channelNameMax + 8}
            placeholder="bate-papo"
            onChange={(event) => setName(event.target.value)}
            onBlur={() => setName(normalizeChannelName(name))}
            autoFocus
          />
          {name && normalizeChannelName(name) !== name && (
            <p className="text-muted-foreground text-sm">Vai ficar #{normalizeChannelName(name)}</p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="channel-emoji">Emoji (opcional)</Label>
          <div className="flex flex-wrap items-center gap-1">
            {CHANNEL_EMOJI_SUGGESTIONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`Usar ${option}`}
                aria-pressed={emoji === option}
                onClick={() => setEmoji(emoji === option ? "" : option)}
                className={cn(
                  "flex size-10 items-center justify-center rounded-xl text-xl outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
                  emoji === option ? "bg-secondary text-secondary-foreground" : "mouse:hover:bg-accent",
                )}
              >
                {option}
              </button>
            ))}
          </div>
          <Input
            id="channel-emoji"
            value={emoji}
            maxLength={16}
            placeholder="Ou cole qualquer emoji"
            onChange={(event) => setEmoji(event.target.value)}
            onBlur={() => setEmoji(normalizeChannelEmoji(emoji))}
            className="sm:max-w-56"
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="channel-description">Descrição (opcional)</Label>
          <Input
            id="channel-description"
            value={description}
            maxLength={COMMUNITY_LIMITS.channelDescriptionMax}
            placeholder="Sobre o que se conversa aqui"
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="channel-policy">Quem publica</Label>
          <Select
            value={postPolicy}
            onValueChange={(value) => setPostPolicy(value as CommunityPostPolicy)}
          >
            <SelectTrigger id="channel-policy">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="members">Todos os membros</SelectItem>
              <SelectItem value="creator_only">Só eu (membros reagem com emoji)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">Quem vê</legend>
          <label className="flex items-center gap-3">
            <input
              type="radio"
              name="channel-access"
              checked={!restricted}
              onChange={() => setRestricted(false)}
              className="accent-primary size-4"
            />
            Todos os planos
          </label>
          <label className="flex items-center gap-3">
            <input
              type="radio"
              name="channel-access"
              checked={restricted}
              onChange={() => setRestricted(true)}
              className="accent-primary size-4"
            />
            Só alguns planos
          </label>
          {restricted && (
            <div className="flex flex-col gap-2 pl-7">
              {selectablePlans.length === 0 ? (
                <p className="text-muted-foreground text-sm">Crie um plano primeiro.</p>
              ) : (
                selectablePlans.map((plan) => (
                  <label key={plan.id} className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={planIds.includes(plan.id)}
                      onChange={(event) =>
                        setPlanIds((current) =>
                          event.target.checked
                            ? [...current, plan.id]
                            : current.filter((id) => id !== plan.id)
                        )
                      }
                      className="accent-primary size-4"
                    />
                    <span className={cn(!plan.isActive && "text-muted-foreground")}>
                      {plan.name}
                      {!plan.isActive && " (arquivado)"}
                    </span>
                  </label>
                ))
              )}
            </div>
          )}
        </fieldset>

        {error && (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button type="submit" disabled={saving}>
            {channel ? "Salvar" : "Criar canal"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function DeleteChannelDialog({
  channel,
  onCancel,
  onDone,
}: {
  channel: CommunityChannel;
  onCancel: () => void;
  onDone: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    try {
      await communityRepository.deleteChannel(channel.id);
      toast.success(`#${channel.name} foi apagado.`);
      await onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível apagar o canal.");
      setBusy(false);
    }
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Apagar #{channel.name}?</DialogTitle>
        <DialogDescription>
          Todas as mensagens do canal somem junto, para todos. Não dá para desfazer.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancelar
        </Button>
        <Button variant="destructive" onClick={() => void confirm()} disabled={busy}>
          Apagar canal
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
