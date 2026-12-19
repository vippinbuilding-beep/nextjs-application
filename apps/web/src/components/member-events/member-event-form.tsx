"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { MemberEventCover } from "@/components/member-events/member-event-cover";
import { DateField } from "@/components/ui/date-field";
import { ImageUploadField } from "@/components/ui/file-upload-field";
import { TimeField } from "@/components/ui/time-field";
import { formatDuration } from "@/lib/member-events/format";
import { COVER_FAILED_MESSAGE, saveMemberEvent } from "@/lib/member-events/save";
import { toast } from "@/lib/toast";
import {
  MEMBER_EVENT_COVER_ACCEPT,
  MEMBER_EVENT_DURATIONS,
  MEMBER_EVENT_LIMITS,
  fromBrasiliaInput,
  normalizeMeetUrl,
  toBrasiliaInput,
  validateMeetUrl,
  validateMemberEventDuration,
  validateMemberEventTitle,
} from "@vippin/core/domain/member-event";
import type { MemberPlan } from "@vippin/core/models/member-area";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { memberEventRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { cn } from "@vippin/ui/lib/utils";
import { FormSection } from "@vippin/ui/page-shell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@vippin/ui/select";
import { Textarea } from "@vippin/ui/textarea";

interface MemberEventFormProps {
  areaId: string;
  plans: MemberPlan[];
  /** Nulo = evento novo. */
  event: MemberEvent | null;
  /** Link já cadastrado (só no editar). */
  meetUrl: string | null;
  /** Optional initial date/time when creating a new event (e.g. from clicking a calendar day). */
  defaultStartsAt?: Date;
  /** Optional callback after saving; when provided, skips panel redirect and default toast. */
  onSaved?: (event: MemberEvent) => void;
}

function validateCoverFile(file: File): string | null {
  if (!file.type.startsWith("image/")) {
    return "A capa precisa ser PNG, JPG, WEBP ou GIF.";
  }
  if (file.size > MEMBER_EVENT_LIMITS.coverMaxBytes) {
    return "A capa pode ter no máximo 5 MB.";
  }
  return null;
}

/** Próxima hora cheia, amanhã, como sugestão para evento novo. */
function defaultStart(): { date: string; time: string } {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60_000);
  const { date } = toBrasiliaInput(tomorrow);
  return { date, time: "19:00" };
}

export function MemberEventForm({
  areaId,
  plans,
  event,
  meetUrl,
  defaultStartsAt,
  onSaved,
}: MemberEventFormProps) {
  const router = useRouter();
  const initialStart = event
    ? toBrasiliaInput(event.startsAt)
    : defaultStartsAt
      ? toBrasiliaInput(defaultStartsAt)
      : defaultStart();

  const [title, setTitle] = useState(event?.title ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [date, setDate] = useState(initialStart.date);
  const [time, setTime] = useState(initialStart.time);
  const [duration, setDuration] = useState(event?.durationMinutes ?? 60);
  const [meet, setMeet] = useState(meetUrl ?? "");
  const [restricted, setRestricted] = useState(Boolean(event?.planIds));
  const [planIds, setPlanIds] = useState<string[]>(event?.planIds ?? []);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreview(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  // Arquivados aparecem só se já estavam marcados.
  const selectablePlans = plans.filter((plan) => plan.isActive || planIds.includes(plan.id));
  // Duração fora da lista (editada antes) continua como opção.
  const durations = (MEMBER_EVENT_DURATIONS as readonly number[]).includes(duration)
    ? [...MEMBER_EVENT_DURATIONS]
    : [...MEMBER_EVENT_DURATIONS, duration].sort((a, b) => a - b);

  async function handleSubmit(formEvent: React.FormEvent) {
    formEvent.preventDefault();

    const startsAt = fromBrasiliaInput(date, time);
    const normalizedMeet = normalizeMeetUrl(meet);
    const problem =
      validateMemberEventTitle(title) ??
      (startsAt ? null : "Informe a data e a hora do evento.") ??
      validateMemberEventDuration(duration) ??
      validateMeetUrl(normalizedMeet) ??
      (restricted && planIds.length === 0
        ? "Escolha pelo menos um plano, ou libere para todos."
        : null);
    if (problem || !startsAt) {
      setError(problem);
      return;
    }
    // Remarcar para o passado é permitido no editar (corrigir um horário);
    // criar no passado não faz sentido.
    if (!event && startsAt.getTime() <= Date.now()) {
      setError("Escolha um horário no futuro.");
      return;
    }

    setError(null);
    setSubmitting(true);
    const data = {
      title,
      description,
      startsAt,
      durationMinutes: duration,
      planIds: restricted ? planIds : null,
      meetUrl: normalizedMeet || null,
    };
    try {
      const { saved, coverFailed } = await saveMemberEvent(memberEventRepository, {
        areaId,
        event,
        data,
        coverFile,
      });
      if (coverFailed) toast.error(COVER_FAILED_MESSAGE);
      if (onSaved) {
        onSaved(saved);
        return;
      }
      if (!coverFailed) toast.success(event ? "Evento salvo." : "Evento agendado.");
      router.push("/painel/membros/eventos");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Não foi possível salvar o evento.";
      setError(message);
      toast.error(message);
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={(formEvent) => void handleSubmit(formEvent)} className="flex flex-col gap-6">
      <Card className="px-6 py-6 sm:px-10 sm:py-8">
        <FormSection title="Sobre o evento" description="O que vai acontecer e por que vale entrar.">
          <div className="flex flex-col gap-2">
            <Label htmlFor="event-title">Título</Label>
            <Input
              id="event-title"
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, MEMBER_EVENT_LIMITS.titleMax))}
              maxLength={MEMBER_EVENT_LIMITS.titleMax}
              placeholder="Ex.: Live de perguntas e respostas"
              required
              disabled={submitting}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="event-description">Descrição (opcional)</Label>
            <Textarea
              id="event-description"
              value={description}
              onChange={(e) =>
                setDescription(e.target.value.slice(0, MEMBER_EVENT_LIMITS.descriptionMax))
              }
              className="min-h-32"
              maxLength={MEMBER_EVENT_LIMITS.descriptionMax}
              placeholder="Pauta, o que levar, para quem é."
              disabled={submitting}
            />
            <p className="text-muted-foreground text-right text-xs">
              {description.length}/{MEMBER_EVENT_LIMITS.descriptionMax}
            </p>
          </div>
        </FormSection>

        <FormSection title="Quando" description="Data e hora no horário de Brasília.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="event-date">Data</Label>
              <DateField
                id="event-date"
                value={date}
                onChange={setDate}
                required
                disabled={submitting}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="event-time">Hora</Label>
              <TimeField
                id="event-time"
                value={time}
                onChange={setTime}
                required
                disabled={submitting}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="event-duration">Duração</Label>
            <Select
              value={String(duration)}
              onValueChange={(value) => setDuration(Number(value))}
              disabled={submitting}
            >
              <SelectTrigger id="event-duration" className="sm:max-w-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {durations.map((minutes) => (
                  <SelectItem key={minutes} value={String(minutes)}>
                    {formatDuration(minutes)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </FormSection>

        <FormSection
          title="Link da chamada"
          description="Crie a reunião no Google Meet e cole o link. Seus membros só veem o link a partir de 15 minutos antes."
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="event-meet">Link do Google Meet (opcional agora)</Label>
            <Input
              id="event-meet"
              type="url"
              inputMode="url"
              value={meet}
              onChange={(e) => setMeet(e.target.value)}
              onBlur={() => setMeet(normalizeMeetUrl(meet))}
              placeholder="https://meet.google.com/abc-defg-hij"
              autoComplete="off"
              disabled={submitting}
            />
            <p className="text-muted-foreground text-sm">
              Pode colocar depois, até a hora do evento.
            </p>
          </div>
        </FormSection>

        <FormSection title="Quem participa" description="Membros dos planos escolhidos veem o evento.">
          <fieldset className="flex flex-col gap-3">
            <legend className="sr-only">Quem participa</legend>
            <label className="flex items-center gap-3">
              <input
                type="radio"
                name="event-access"
                checked={!restricted}
                onChange={() => setRestricted(false)}
                className="accent-primary size-4"
                disabled={submitting}
              />
              Todos os membros
            </label>
            <label className="flex items-center gap-3">
              <input
                type="radio"
                name="event-access"
                checked={restricted}
                onChange={() => setRestricted(true)}
                className="accent-primary size-4"
                disabled={submitting}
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
                        onChange={(e) =>
                          setPlanIds((current) =>
                            e.target.checked
                              ? [...current, plan.id]
                              : current.filter((id) => id !== plan.id)
                          )
                        }
                        className="accent-primary size-4"
                        disabled={submitting}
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
        </FormSection>

        <FormSection title="Capa" description="Aparece na agenda e na página do evento.">
          {(coverPreview || event?.coverPath) && (
            <MemberEventCover
              eventId={event?.id ?? "novo"}
              coverPath={event?.coverPath}
              previewUrl={coverPreview}
              className="max-w-md"
            />
          )}
          <ImageUploadField
            id="event-cover"
            accept={MEMBER_EVENT_COVER_ACCEPT}
            file={coverFile}
            onFileChange={setCoverFile}
            validate={validateCoverFile}
            onValidationError={setError}
            existingFileName={event?.coverPath && !coverFile ? "Capa atual" : null}
            hint="PNG, JPG, WEBP ou GIF até 5 MB, na horizontal (16:9)."
            disabled={submitting}
          />
        </FormSection>
      </Card>

      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}

      <div className="flex justify-end">
        <Button type="submit" size="lg" disabled={submitting}>
          {submitting ? "Salvando..." : event ? "Salvar alterações" : "Agendar evento"}
        </Button>
      </div>
    </form>
  );
}
