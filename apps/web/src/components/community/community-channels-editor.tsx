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

import { PlanAccessChips } from "@/components/ui/plan-access-chips";
import { SaveButton, type SaveButtonStatus } from "@/components/ui/save-button";
import { SegmentedPills } from "@/components/ui/segmented-pills";
import { TitleField } from "@/components/ui/title-field";
import { focusInvalidField } from "@/lib/forms/event-shortcuts";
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
            onCancel={closeDialog}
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

const CHANNEL_POLICY_OPTIONS = [
  { value: "members", label: "Todos publicam" },
  { value: "creator_only", label: "Só você publica" },
] as const satisfies readonly { value: CommunityPostPolicy; label: string }[];

const CHANNEL_SAVED_MS = 420;

type ChannelErrorField = "name" | "plans";

function ChannelFormDialog({
  areaId,
  channel,
  plans,
  onCancel,
  onDone,
}: {
  areaId: string;
  channel: CommunityChannel | null;
  plans: MemberPlan[];
  onCancel: () => void;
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
  const [fieldError, setFieldError] = useState<{
    field: ChannelErrorField;
    message: string;
  } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveButtonStatus>("idle");

  const nameRef = useRef<HTMLTextAreaElement>(null);
  const plansRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const busy = saveStatus !== "idle";

  // Archived plans appear only if already checked (existing members keep their plan).
  const selectablePlans = plans.filter((plan) => plan.isActive || planIds.includes(plan.id));
  const normalizedPreview = normalizeChannelName(name);
  const normalizedEmoji = normalizeChannelEmoji(emoji);

  function clearFieldError(field: ChannelErrorField) {
    setFieldError((current) => (current?.field === field ? null : current));
  }

  function showValidationError(field: ChannelErrorField, message: string) {
    setFieldError({ field, message });
    setSubmitError(null);
    focusInvalidField(field === "name" ? nameRef.current : plansRef.current);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;

    const normalized = normalizeChannelName(name);
    const nameError = validateChannelName(normalized);
    if (nameError) {
      showValidationError("name", nameError);
      return;
    }
    if (restricted && planIds.length === 0) {
      showValidationError("plans", "Escolha pelo menos um plano, ou libere para todos.");
      return;
    }

    setFieldError(null);
    setSubmitError(null);
    setSaveStatus("saving");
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

      setSaveStatus("saved");
      await new Promise((resolve) => setTimeout(resolve, CHANNEL_SAVED_MS));
      if (!mountedRef.current) return;

      toast.success(channel ? "Canal salvo." : "Canal criado.");
      await onDone();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Não foi possível salvar o canal.");
      setSaveStatus("idle");
    }
  }

  return (
    <DialogContent className="flex max-h-[90vh] max-w-lg flex-col gap-0 overflow-hidden rounded-2xl p-0">
      <DialogHeader className="border-border/70 shrink-0 border-b px-6 py-5 pr-12">
        <DialogTitle className="text-xl">{channel ? "Editar canal" : "Novo canal"}</DialogTitle>
        <DialogDescription className="text-balance">
          O nome vira o endereço do canal, sem acento nem espaço.
        </DialogDescription>
      </DialogHeader>

      <form
        noValidate
        onSubmit={(event) => void submit(event)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          <div className="flex flex-col gap-6">
            <TitleField
              id="channel-name"
              label="Nome do canal"
              value={name}
              maxLength={COMMUNITY_LIMITS.channelNameMax + 8}
              placeholder="bate-papo"
              prefix={normalizedEmoji ? `# ${normalizedEmoji}` : "#"}
              size="dialog"
              autoFocus
              disabled={busy}
              onChange={(next) => {
                setName(next);
                clearFieldError("name");
              }}
              onBlur={() => setName(normalizeChannelName(name))}
              error={fieldError?.field === "name" ? fieldError.message : null}
              hint={
                name && normalizedPreview && normalizedPreview !== name
                  ? `Vai ficar #${normalizedPreview}`
                  : null
              }
              inputRef={nameRef}
            />

            <div className="flex flex-col gap-2.5">
              <Label htmlFor="channel-emoji" className="text-sm font-medium">
                Emoji (opcional)
              </Label>
              <div className="flex flex-wrap items-center gap-1">
                {CHANNEL_EMOJI_SUGGESTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    disabled={busy}
                    aria-label={`Usar ${option}`}
                    aria-pressed={emoji === option}
                    onClick={() => setEmoji(emoji === option ? "" : option)}
                    className={cn(
                      "interactive-press flex size-10 cursor-pointer items-center justify-center rounded-xl border text-xl outline-none transition-[background-color,border-color,transform] duration-200 ease-spring-soft focus-visible:ring-4 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50",
                      emoji === option
                        ? "border-foreground/35 bg-accent"
                        : "border-transparent mouse:hover:bg-accent/70",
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
                disabled={busy}
                onChange={(event) => setEmoji(event.target.value)}
                onBlur={() => setEmoji(normalizeChannelEmoji(emoji))}
                className="h-10 text-base sm:max-w-56 md:text-[15px]"
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="channel-description" className="text-sm font-medium">
                Descrição (opcional)
              </Label>
              <Input
                id="channel-description"
                value={description}
                maxLength={COMMUNITY_LIMITS.channelDescriptionMax}
                placeholder="Sobre o que se conversa aqui"
                disabled={busy}
                onChange={(event) => setDescription(event.target.value)}
                className="h-11 text-base md:text-[15px]"
              />
            </div>

            <div className="border-border/70 flex flex-col gap-2.5 border-t pt-6">
              <Label className="text-sm font-medium">Quem publica</Label>
              <SegmentedPills
                options={CHANNEL_POLICY_OPTIONS}
                value={postPolicy}
                onChange={setPostPolicy}
                ariaLabel="Quem publica no canal"
                wrap={false}
                disabled={busy}
              />
              <p className="text-muted-foreground text-balance text-[13px]">
                {postPolicy === "creator_only"
                  ? "Só você publica neste canal; os membros reagem com emoji."
                  : "Todos os membros podem abrir conversas e responder."}
              </p>
            </div>

            <div className="border-border/70 flex flex-col gap-2.5 border-t pt-6">
              <Label className="text-sm font-medium">Quem vê</Label>
              <PlanAccessChips
                plans={selectablePlans}
                restricted={restricted}
                selectedPlanIds={planIds}
                onChange={({ restricted: nextRestricted, planIds: nextIds }) => {
                  setRestricted(nextRestricted);
                  setPlanIds(nextIds);
                  clearFieldError("plans");
                }}
                allLabel="Todos os planos"
                disabled={busy}
                error={fieldError?.field === "plans" ? fieldError.message : null}
                containerRef={plansRef}
              />
            </div>

            {submitError && (
              <p className="text-destructive text-sm font-medium" role="alert">
                {submitError}
              </p>
            )}
          </div>
        </div>

        <div className="bg-card border-border/70 flex shrink-0 items-center justify-end gap-3 border-t px-6 py-4">
          <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
            Cancelar
          </Button>
          <SaveButton status={saveStatus} idleLabel={channel ? "Salvar" : "Criar canal"} />
        </div>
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
    <DialogContent className="rounded-2xl">
      <DialogHeader>
        <DialogTitle>Apagar #{channel.name}?</DialogTitle>
        <DialogDescription className="text-balance">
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
