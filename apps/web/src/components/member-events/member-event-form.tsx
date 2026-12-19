"use client";

import { Clock, Lock, Users, Video } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { MemberEventArt } from "@/components/member-events/member-event-art";
import { getMemberEventCoverUrl } from "@/components/member-events/member-event-cover";
import { CoverDropzone } from "@/components/ui/cover-dropzone";
import { DateField } from "@/components/ui/date-field";
import { PlanAccessChips } from "@/components/ui/plan-access-chips";
import { SaveButton, type SaveButtonStatus } from "@/components/ui/save-button";
import { SegmentedPills } from "@/components/ui/segmented-pills";
import { TimeField } from "@/components/ui/time-field";
import { TitleField } from "@/components/ui/title-field";
import {
  buildEventDateShortcuts,
  focusInvalidField,
  formatCompactDuration,
} from "@/lib/forms/event-shortcuts";
import { formatDuration, formatEventShortDay, formatEventTime } from "@/lib/member-events/format";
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
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { cn } from "@vippin/ui/lib/utils";
import { Textarea } from "@vippin/ui/textarea";
import { CROP_COVER, useImageCrop } from "@/components/ui/image-crop-dialog";

const CUSTOM_DATE_VALUE = "__custom__";
const SAVED_FEEDBACK_MS = 420;

type EventErrorField = "title" | "schedule" | "duration" | "meet" | "plans" | "cover";

interface MemberEventFormProps {
  areaId: string;
  plans: MemberPlan[];
  /** Null when creating a new event. */
  event: MemberEvent | null;
  /** Existing call link (edit flow only). */
  meetUrl: string | null;
  /** Optional initial date/time when creating a new event (e.g. from clicking a calendar day). */
  defaultStartsAt?: Date;
  /** Optional callback after saving; when provided, skips panel redirect and default toast. */
  onSaved?: (event: MemberEvent) => void;
  /** "page" renders a live member preview beside/above the form; "dialog" uses a single-column layout with a fixed footer. */
  variant?: "page" | "dialog";
  /** Optional cancel handler rendered as a text button in dialog mode. */
  onCancel?: () => void;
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

/** Tomorrow at 19:00 (Brasília) as default suggestion for a new event. */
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
  variant = "page",
  onCancel,
}: MemberEventFormProps) {
  const { withCrop, cropDialog } = useImageCrop();
  const router = useRouter();
  const isDialog = variant === "dialog";

  const dateShortcuts = useMemo(() => buildEventDateShortcuts(new Date()), []);
  const initialStart = useMemo(
    () =>
      event
        ? toBrasiliaInput(event.startsAt)
        : defaultStartsAt
          ? toBrasiliaInput(defaultStartsAt)
          : defaultStart(),
    // Captured once on mount; dialogs remount with a fresh `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [title, setTitle] = useState(event?.title ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [date, setDate] = useState(initialStart.date);
  const [time, setTime] = useState(initialStart.time);
  const [customDateOpen, setCustomDateOpen] = useState(
    () => !dateShortcuts.some((shortcut) => shortcut.value === initialStart.date),
  );
  const [datePopoverOpen, setDatePopoverOpen] = useState(false);
  const [duration, setDuration] = useState(event?.durationMinutes ?? 60);
  const [meet, setMeet] = useState(meetUrl ?? "");
  const [restricted, setRestricted] = useState(Boolean(event?.planIds));
  const [planIds, setPlanIds] = useState<string[]>(event?.planIds ?? []);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ field: EventErrorField; message: string } | null>(
    null,
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveButtonStatus>("idle");

  const titleRef = useRef<HTMLTextAreaElement>(null);
  const scheduleRef = useRef<HTMLDivElement>(null);
  const dateTriggerRef = useRef<HTMLButtonElement>(null);
  const durationRef = useRef<HTMLDivElement>(null);
  const meetRef = useRef<HTMLInputElement>(null);
  const plansRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreview(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  const busy = saveStatus !== "idle";

  // Archived plans appear only if already checked.
  const selectablePlans = useMemo(
    () => plans.filter((plan) => plan.isActive || planIds.includes(plan.id)),
    [plans, planIds],
  );

  // Preserve custom durations from previously edited events.
  const durations = useMemo(
    () =>
      (MEMBER_EVENT_DURATIONS as readonly number[]).includes(duration)
        ? [...MEMBER_EVENT_DURATIONS]
        : [...MEMBER_EVENT_DURATIONS, duration].sort((a, b) => a - b),
    [duration],
  );

  const datePillOptions = useMemo(
    () => [
      ...dateShortcuts.map((shortcut) => ({ value: shortcut.value, label: shortcut.label })),
      { value: CUSTOM_DATE_VALUE, label: "Outra data" },
    ],
    [dateShortcuts],
  );

  const durationPillOptions = useMemo(
    () =>
      durations.map((minutes) => ({
        value: String(minutes),
        label: formatCompactDuration(minutes),
      })),
    [durations],
  );

  const matchesShortcut = dateShortcuts.some((shortcut) => shortcut.value === date);
  const activeDatePill = customDateOpen || !matchesShortcut ? CUSTOM_DATE_VALUE : date;
  const showDateField = customDateOpen || !matchesShortcut;

  const previewStartsAt = useMemo(() => fromBrasiliaInput(date, time), [date, time]);
  const existingCoverUrl =
    event?.coverPath ? getMemberEventCoverUrl(event.id, event.coverPath) : null;
  const dropzonePreviewUrl = coverPreview ?? existingCoverUrl;

  function clearFieldError(field: EventErrorField) {
    setFieldError((current) => (current?.field === field ? null : current));
  }

  function showValidationError(field: EventErrorField, message: string) {
    setFieldError({ field, message });
    setSubmitError(null);
    const targetMap: Record<EventErrorField, HTMLElement | null> = {
      title: titleRef.current,
      schedule: showDateField ? (dateTriggerRef.current ?? scheduleRef.current) : scheduleRef.current,
      duration: durationRef.current,
      meet: meetRef.current,
      plans: plansRef.current,
      cover: null,
    };
    focusInvalidField(targetMap[field]);
  }

  function handleDatePillChange(value: string) {
    clearFieldError("schedule");
    if (value === CUSTOM_DATE_VALUE) {
      setCustomDateOpen(true);
      setDatePopoverOpen(true);
      return;
    }
    setDate(value);
    setCustomDateOpen(false);
    setDatePopoverOpen(false);
  }

  async function handleSubmit(formEvent: React.FormEvent) {
    formEvent.preventDefault();
    if (busy) return;

    const titleProblem = validateMemberEventTitle(title);
    if (titleProblem) {
      showValidationError("title", titleProblem);
      return;
    }

    const startsAt = fromBrasiliaInput(date, time);
    if (!startsAt) {
      showValidationError("schedule", "Informe a data e a hora do evento.");
      return;
    }

    // Rescheduling to the past is allowed when editing (fixing a time);
    // creating a new event in the past is not.
    if (!event && startsAt.getTime() <= Date.now()) {
      showValidationError("schedule", "Escolha um horário no futuro.");
      return;
    }

    const durationProblem = validateMemberEventDuration(duration);
    if (durationProblem) {
      showValidationError("duration", durationProblem);
      return;
    }

    const normalizedMeet = normalizeMeetUrl(meet);
    const meetProblem = validateMeetUrl(normalizedMeet);
    if (meetProblem) {
      showValidationError("meet", meetProblem);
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

      setSaveStatus("saved");
      await new Promise((resolve) => setTimeout(resolve, SAVED_FEEDBACK_MS));
      if (!mountedRef.current) return;

      if (onSaved) {
        onSaved(saved);
        return;
      }
      if (!coverFailed) toast.success(event ? "Evento salvo." : "Evento agendado.");
      router.push("/painel/membros/eventos");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Não foi possível salvar o evento.";
      setSubmitError(message);
      toast.error(message);
      setSaveStatus("idle");
    }
  }

  const formFields = (
    <div className={cn("flex flex-col", isDialog ? "gap-7" : "gap-10")}>
      <TitleField
        id="event-title"
        label="Título do evento"
        value={title}
        onChange={(next) => {
          setTitle(next);
          clearFieldError("title");
        }}
        placeholder="Dê um nome ao evento"
        maxLength={MEMBER_EVENT_LIMITS.titleMax}
        disabled={busy}
        autoFocus={isDialog && !event}
        size={isDialog ? "dialog" : "page"}
        error={fieldError?.field === "title" ? fieldError.message : null}
        inputRef={titleRef}
      />

      <div className="flex flex-col gap-2">
        <Label htmlFor="event-description" className="text-sm font-medium">
          Descrição (opcional)
        </Label>
        <Textarea
          id="event-description"
          value={description}
          onChange={(e) =>
            setDescription(e.target.value.slice(0, MEMBER_EVENT_LIMITS.descriptionMax))
          }
          className={cn("text-base md:text-[15px]", isDialog ? "min-h-24" : "min-h-28")}
          maxLength={MEMBER_EVENT_LIMITS.descriptionMax}
          placeholder="Pauta, o que levar, para quem é."
          disabled={busy}
        />
        <p className="text-muted-foreground text-right text-[13px] tabular-nums">
          {description.length}/{MEMBER_EVENT_LIMITS.descriptionMax}
        </p>
      </div>

      <section
        ref={scheduleRef}
        tabIndex={-1}
        aria-labelledby="event-when-heading"
        className="border-border/70 flex flex-col gap-5 border-t pt-7 outline-none"
      >
        <div className="flex flex-col gap-1">
          <h2 id="event-when-heading" className="text-base font-semibold">
            Quando
          </h2>
          <p className="text-muted-foreground text-balance text-sm">
            Data e hora no horário de Brasília.
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <Label className="text-sm font-medium">Data</Label>
          <SegmentedPills
            options={datePillOptions}
            value={activeDatePill}
            onChange={handleDatePillChange}
            ariaLabel="Atalhos de data do evento"
            disabled={busy}
          />
        </div>

        <div className={cn("grid gap-4", showDateField ? "sm:grid-cols-2" : "sm:max-w-52")}>
          {showDateField && (
            <div className="animate-[pop_200ms_var(--spring-soft)_both] flex flex-col gap-2">
              <Label htmlFor="event-date" className="text-sm font-medium">
                Escolher data
              </Label>
              <DateField
                id="event-date"
                value={date}
                onChange={(next) => {
                  setDate(next);
                  clearFieldError("schedule");
                  if (dateShortcuts.some((shortcut) => shortcut.value === next)) {
                    setCustomDateOpen(false);
                  }
                }}
                open={datePopoverOpen}
                onOpenChange={setDatePopoverOpen}
                invalid={fieldError?.field === "schedule"}
                triggerRef={dateTriggerRef}
                required
                disabled={busy}
              />
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="event-time" className="text-sm font-medium">
              Hora
            </Label>
            <TimeField
              id="event-time"
              value={time}
              onChange={(next) => {
                setTime(next);
                clearFieldError("schedule");
              }}
              required
              disabled={busy}
            />
          </div>
        </div>

        {fieldError?.field === "schedule" && (
          <p role="alert" className="text-destructive text-[13px] font-medium">
            {fieldError.message}
          </p>
        )}

        <div ref={durationRef} tabIndex={-1} className="flex flex-col gap-2.5 outline-none">
          <Label className="text-sm font-medium">Duração</Label>
          <SegmentedPills
            options={durationPillOptions}
            value={String(duration)}
            onChange={(next) => {
              setDuration(Number(next));
              clearFieldError("duration");
            }}
            ariaLabel="Duração do evento"
            disabled={busy}
          />
          {fieldError?.field === "duration" && (
            <p role="alert" className="text-destructive text-[13px] font-medium">
              {fieldError.message}
            </p>
          )}
        </div>
      </section>

      <section
        aria-labelledby="event-meet-heading"
        className="border-border/70 flex flex-col gap-3 border-t pt-7"
      >
        <div className="flex flex-col gap-1">
          <h2 id="event-meet-heading" className="text-base font-semibold">
            Link da chamada
          </h2>
          <p className="text-muted-foreground text-balance text-sm">
            Cole o link do Google Meet. Seus membros só veem o link a partir de 15 minutos antes.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="event-meet" className="sr-only">
            Link do Google Meet (opcional agora)
          </Label>
          <div className="relative">
            <Video
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
              aria-hidden
            />
            <Input
              ref={meetRef}
              id="event-meet"
              type="url"
              inputMode="url"
              value={meet}
              onChange={(e) => {
                setMeet(e.target.value);
                clearFieldError("meet");
              }}
              onBlur={() => setMeet(normalizeMeetUrl(meet))}
              placeholder="https://meet.google.com/abc-defg-hij"
              autoComplete="off"
              aria-invalid={fieldError?.field === "meet" || undefined}
              disabled={busy}
              className="h-11 pl-10 text-base md:text-[15px]"
            />
          </div>
          {fieldError?.field === "meet" ? (
            <p role="alert" className="text-destructive text-[13px] font-medium">
              {fieldError.message}
            </p>
          ) : (
            <p className="text-muted-foreground text-[13px]">
              Opcional agora. Você pode colocar até a hora do evento.
            </p>
          )}
        </div>
      </section>

      <section
        aria-labelledby="event-access-heading"
        className="border-border/70 flex flex-col gap-3.5 border-t pt-7"
      >
        <div className="flex flex-col gap-1">
          <h2 id="event-access-heading" className="text-base font-semibold">
            Quem participa
          </h2>
          <p className="text-muted-foreground text-balance text-sm">
            Escolha os planos que podem ver e entrar no evento.
          </p>
        </div>

        <PlanAccessChips
          plans={selectablePlans}
          restricted={restricted}
          selectedPlanIds={planIds}
          onChange={({ restricted: nextRestricted, planIds: nextIds }) => {
            setRestricted(nextRestricted);
            setPlanIds(nextIds);
            clearFieldError("plans");
          }}
          allLabel="Todos os membros"
          disabled={busy}
          error={fieldError?.field === "plans" ? fieldError.message : null}
          containerRef={plansRef}
        />
      </section>

      <section
        aria-labelledby="event-cover-heading"
        className="border-border/70 flex flex-col gap-3.5 border-t pt-7"
      >
        <div className="flex flex-col gap-1">
          <h2 id="event-cover-heading" className="text-base font-semibold">
            Capa
          </h2>
          <p className="text-muted-foreground text-balance text-sm">
            Aparece na agenda e na página do evento.
          </p>
        </div>

        {cropDialog}
        <CoverDropzone
          id="event-cover"
          accept={MEMBER_EVENT_COVER_ACCEPT}
          file={coverFile}
          onFileChange={withCrop(CROP_COVER, setCoverFile)}
          previewUrl={dropzonePreviewUrl}
          existingLabel={event?.coverPath ? "Capa atual" : null}
          validate={validateCoverFile}
          onValidationError={(message) =>
            setFieldError(message ? { field: "cover", message } : null)
          }
          hint="PNG, JPG, WEBP ou GIF até 5 MB, na horizontal (16:9)."
          disabled={busy}
        />
        {fieldError?.field === "cover" && (
          <p role="alert" className="text-destructive text-[13px] font-medium">
            {fieldError.message}
          </p>
        )}
      </section>

      {submitError && (
        <p className="text-destructive text-sm font-medium" role="alert">
          {submitError}
        </p>
      )}
    </div>
  );

  if (isDialog) {
    return (
      <form
        noValidate
        onSubmit={(formEvent) => void handleSubmit(formEvent)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">{formFields}</div>

        <div className="bg-card border-border/70 flex shrink-0 items-center justify-end gap-3 border-t px-6 py-4">
          {onCancel && (
            <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
              Cancelar
            </Button>
          )}
          <SaveButton
            status={saveStatus}
            idleLabel={event ? "Salvar alterações" : "Agendar evento"}
          />
        </div>
      </form>
    );
  }

  const selectedPlanNames = selectablePlans
    .filter((plan) => planIds.includes(plan.id))
    .map((plan) => plan.name);

  return (
    <form
      noValidate
      onSubmit={(formEvent) => void handleSubmit(formEvent)}
      className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-12 xl:grid-cols-[minmax(0,1fr)_22rem]"
    >
      <div className="flex min-w-0 flex-col gap-10">
        {formFields}

        <div className="border-border/70 flex items-center justify-end gap-3 border-t pt-6">
          <SaveButton
            status={saveStatus}
            size="lg"
            idleLabel={event ? "Salvar alterações" : "Agendar evento"}
          />
        </div>
      </div>

      <aside
        aria-label="Prévia para membros"
        className="order-first flex flex-col gap-3 lg:sticky lg:top-8 lg:order-last"
      >
        <p className="text-muted-foreground text-[13px] font-medium">
          Como o membro vai ver
        </p>

        <EventLivePreviewCard
          eventId={event?.id ?? areaId}
          coverPath={event?.coverPath}
          previewUrl={coverPreview}
          title={title}
          startsAt={previewStartsAt}
          durationMinutes={duration}
          restricted={restricted}
          planNames={selectedPlanNames}
        />
      </aside>
    </form>
  );
}

/**
 * Live preview mirroring `NextEventCard` + `MemberEventArt` in the member area's
 * dark look so the creator sees the card update as they type and pick options.
 */
function EventLivePreviewCard({
  eventId,
  coverPath,
  previewUrl,
  title,
  startsAt,
  durationMinutes,
  restricted,
  planNames,
}: {
  eventId: string;
  coverPath?: string | null;
  previewUrl: string | null;
  title: string;
  startsAt: Date | null;
  durationMinutes: number;
  restricted: boolean;
  planNames: string[];
}) {
  const trimmedTitle = title.trim();
  const displayTitle = trimmedTitle || "Dê um nome ao evento";
  const dateLabel = startsAt
    ? `${formatEventShortDay(startsAt)} às ${formatEventTime(startsAt)}`
    : "Escolha data e hora";
  const shortDay = startsAt ? formatEventShortDay(startsAt) : "Em breve";
  const accessLabel = !restricted
    ? "Todos os membros"
    : planNames.length > 0
      ? planNames.join(", ")
      : "Escolha os planos";

  return (
    <div className="dark member-area bg-background text-foreground shadow-surface flex flex-col gap-3.5 rounded-2xl p-4 sm:p-5">
      <p className="text-sm font-semibold text-foreground">Próxima live</p>

      <div className="flex flex-col gap-3">
        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10">
          <MemberEventArt
            eventId={eventId}
            coverPath={coverPath}
            previewUrl={previewUrl}
            fallbackTitle={trimmedTitle || undefined}
            aspectClassName="size-full"
            sizes="360px"
            className="rounded-none"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/85 via-black/35 to-transparent"
          />
          <div className="pointer-events-none absolute bottom-2.5 left-3 z-10 text-[13px] font-medium text-white">
            {shortDay}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <p
            className={cn(
              "line-clamp-2 text-base font-semibold leading-snug break-words",
              trimmedTitle ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {displayTitle}
          </p>
          <p className="text-muted-foreground text-sm tabular-nums">{dateLabel}</p>
        </div>

        <div className="border-border/80 flex flex-col gap-1.5 border-t pt-3 text-[13px] text-muted-foreground">
          <span className="flex items-center gap-2">
            <Clock className="size-3.5 shrink-0" aria-hidden />
            <span>{formatDuration(durationMinutes)}</span>
          </span>
          <span className="flex items-center gap-2">
            {restricted ? (
              <Lock className="size-3.5 shrink-0" aria-hidden />
            ) : (
              <Users className="size-3.5 shrink-0" aria-hidden />
            )}
            <span className="truncate">{accessLabel}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
