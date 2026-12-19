"use client";

import { CalendarDays, Tag, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { MemberVideoArt } from "@/components/recordings/member-video-art";
import { getRecordingCoverUrl } from "@/components/recordings/recording-cover";
import { RecordingSaleFields } from "@/components/recordings/recording-sale-fields";
import { CoverDropzone } from "@/components/ui/cover-dropzone";
import { SaveButton, type SaveButtonStatus } from "@/components/ui/save-button";
import { TitleField } from "@/components/ui/title-field";
import { focusInvalidField } from "@/lib/forms/event-shortcuts";
import { formatRecordingDuration, uploadRecordingCover } from "@/lib/recordings/format";
import { saveRecording } from "@/lib/recordings/save-recording";
import { toast } from "@/lib/toast";
import { centsToReaisInput, formatBRL, parseReaisToCents } from "@vippin/core/domain/money";
import {
  RECORDING_COVER_ACCEPT,
  RECORDING_LIMITS,
  planRecordingSaleChange,
  validateRecordingDescription,
  validateRecordingPrice,
  validateRecordingTitle,
} from "@vippin/core/domain/recording";
import type { MemberEvent } from "@vippin/core/models/member-event";
import type { Recording } from "@vippin/core/models/recording";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import { Label } from "@vippin/ui/label";
import { cn } from "@vippin/ui/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@vippin/ui/select";
import { Textarea } from "@vippin/ui/textarea";
import { CROP_COVER, useImageCrop } from "@/components/ui/image-crop-dialog";

const NO_EVENT_VALUE = "__none__";
const COVER_MAX_BYTES = 5 * 1024 * 1024;
const SAVED_NAVIGATE_MS = 420;
const SAVED_RESET_MS = 1200;

type RecordingErrorField = "title" | "description" | "price" | "cover";

interface RecordingFormProps {
  areaId: string;
  events: MemberEvent[];
  hasPayoutDetails: boolean;
  /** Null when creating a new recording. */
  recording: Recording | null;
  onSaved?: (recording: Recording) => void;
}

function validateCoverFile(file: File): string | null {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    return "A capa precisa ser PNG, JPG ou WEBP.";
  }
  if (file.size > COVER_MAX_BYTES) {
    return "A capa pode ter no máximo 5 MB.";
  }
  return null;
}

export function RecordingForm({
  areaId,
  events,
  hasPayoutDetails,
  recording,
  onSaved,
}: RecordingFormProps) {
  const { withCrop, cropDialog } = useImageCrop();
  const router = useRouter();

  const [title, setTitle] = useState(recording?.title ?? "");
  const [description, setDescription] = useState(recording?.description ?? "");
  const [eventId, setEventId] = useState<string>(recording?.eventId ?? NO_EVENT_VALUE);
  const [forSale, setForSale] = useState(recording?.forSale ?? false);
  const [priceText, setPriceText] = useState(
    recording?.priceCents ? centsToReaisInput(recording.priceCents) : "",
  );
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{
    field: RecordingErrorField;
    message: string;
  } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveButtonStatus>("idle");
  // Created on a prior attempt where a subsequent step (sale, cover) failed:
  // the next submit updates this row instead of creating a duplicate.
  const [created, setCreated] = useState<Recording | null>(null);

  const titleRef = useRef<HTMLTextAreaElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);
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
  const existingCoverUrl = recording?.coverPath
    ? getRecordingCoverUrl(recording.id, recording.coverPath)
    : null;
  const dropzonePreviewUrl = coverPreview ?? existingCoverUrl;

  const linkedEventTitle = useMemo(() => {
    if (eventId === NO_EVENT_VALUE) return null;
    return events.find((event) => event.id === eventId)?.title ?? null;
  }, [eventId, events]);

  const parsedPriceCents = useMemo(() => parseReaisToCents(priceText), [priceText]);

  function clearFieldError(field: RecordingErrorField) {
    setFieldError((current) => (current?.field === field ? null : current));
  }

  function showValidationError(field: RecordingErrorField, message: string) {
    setFieldError({ field, message });
    setSubmitError(null);
    const targets: Record<RecordingErrorField, HTMLElement | null> = {
      title: titleRef.current,
      description: descriptionRef.current,
      price: priceInputRef.current,
      cover: null,
    };
    focusInvalidField(targets[field]);
  }

  async function handleSubmit(formEvent: React.FormEvent) {
    formEvent.preventDefault();
    if (busy) return;

    const titleProblem = validateRecordingTitle(title);
    if (titleProblem) {
      showValidationError("title", titleProblem);
      return;
    }

    const descriptionProblem = validateRecordingDescription(description);
    if (descriptionProblem) {
      showValidationError("description", descriptionProblem);
      return;
    }

    // Without payout details the sale fields are hidden: saving neither
    // touches sale state nor validates price.
    const priceCents = hasPayoutDetails && forSale ? parseReaisToCents(priceText) : null;
    const priceProblem = hasPayoutDetails ? validateRecordingPrice(forSale, priceCents) : null;
    if (priceProblem) {
      showValidationError("price", priceProblem);
      return;
    }

    setFieldError(null);
    setSubmitError(null);
    setSaveStatus("saving");

    const existing = recording ?? created;
    const fields = {
      title: title.trim(),
      description: description.trim() || null,
      eventId: eventId === NO_EVENT_VALUE ? null : eventId,
    };

    try {
      const saved = await saveRecording(
        { repository: recordingRepository, uploadCover: uploadRecordingCover },
        {
          areaId,
          existing,
          fields,
          sale: planRecordingSaleChange({
            saleFieldsVisible: hasPayoutDetails,
            current: existing,
            forSale,
            priceCents,
          }),
          coverFile,
          onCreated: setCreated,
        },
      );
      setCoverFile(null);
      setSaveStatus("saved");

      if (recording) {
        toast.success("Alterações salvas.");
        onSaved?.(saved);
        await new Promise((resolve) => setTimeout(resolve, SAVED_RESET_MS));
        if (mountedRef.current) setSaveStatus("idle");
      } else {
        await new Promise((resolve) => setTimeout(resolve, SAVED_NAVIGATE_MS));
        if (!mountedRef.current) return;
        toast.success("Vídeo criado. Agora envie o arquivo.");
        router.push(`/painel/membros/videos/${saved.id}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Não foi possível salvar o vídeo.";
      setSubmitError(message);
      toast.error(message);
      setSaveStatus("idle");
    }
  }

  return (
    <form
      noValidate
      onSubmit={(formEvent) => void handleSubmit(formEvent)}
      className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-12 xl:grid-cols-[minmax(0,1fr)_22rem]"
    >
      <div className="flex min-w-0 flex-col gap-10">
        <TitleField
          id="recording-title"
          label="Título do vídeo"
          value={title}
          onChange={(next) => {
            setTitle(next);
            clearFieldError("title");
          }}
          placeholder="Dê um nome ao vídeo"
          maxLength={RECORDING_LIMITS.titleMaxLength}
          disabled={busy}
          error={fieldError?.field === "title" ? fieldError.message : null}
          inputRef={titleRef}
        />

        <div className="flex flex-col gap-2">
          <Label htmlFor="recording-description" className="text-sm font-medium">
            Descrição (opcional)
          </Label>
          <Textarea
            ref={descriptionRef}
            id="recording-description"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value.slice(0, RECORDING_LIMITS.descriptionMaxLength));
              clearFieldError("description");
            }}
            className="min-h-32 text-base md:text-[15px]"
            maxLength={RECORDING_LIMITS.descriptionMaxLength}
            placeholder="Resumo do conteúdo, capítulos, materiais citados."
            aria-invalid={fieldError?.field === "description" || undefined}
            disabled={busy}
          />
          <div className="flex items-center justify-between gap-4">
            {fieldError?.field === "description" ? (
              <p role="alert" className="text-destructive text-[13px] font-medium">
                {fieldError.message}
              </p>
            ) : (
              <span />
            )}
            <p className="text-muted-foreground text-right text-[13px] tabular-nums">
              {description.length}/{RECORDING_LIMITS.descriptionMaxLength}
            </p>
          </div>
        </div>

        <section
          aria-labelledby="recording-cover-heading"
          className="border-border/70 flex flex-col gap-3.5 border-t pt-7"
        >
          <div className="flex flex-col gap-1">
            <h2 id="recording-cover-heading" className="text-base font-semibold">
              Capa
            </h2>
            <p className="text-muted-foreground text-balance text-sm">
              Aparece na aba de vídeos e na página pública.
            </p>
          </div>

          {cropDialog}
          <CoverDropzone
            id="recording-cover"
            accept={RECORDING_COVER_ACCEPT}
            file={coverFile}
            onFileChange={withCrop(CROP_COVER, setCoverFile)}
            previewUrl={dropzonePreviewUrl}
            existingLabel={recording?.coverPath ? "Capa atual" : null}
            validate={validateCoverFile}
            onValidationError={(message) =>
              setFieldError(message ? { field: "cover", message } : null)
            }
            hint="PNG, JPG ou WEBP até 5 MB, na horizontal (16:9)."
            disabled={busy}
          />
          {fieldError?.field === "cover" && (
            <p role="alert" className="text-destructive text-[13px] font-medium">
              {fieldError.message}
            </p>
          )}
        </section>

        {events.length > 0 && (
          <section
            aria-labelledby="recording-event-heading"
            className="border-border/70 flex flex-col gap-3 border-t pt-7"
          >
            <div className="flex flex-col gap-1">
              <h2 id="recording-event-heading" className="text-base font-semibold">
                Evento de origem (opcional)
              </h2>
              <p className="text-muted-foreground text-balance text-sm">
                Se ligado a um evento, aparece um atalho “Assistir vídeo” na agenda.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="recording-event" className="sr-only">
                Evento de origem
              </Label>
              <Select value={eventId} onValueChange={setEventId} disabled={busy}>
                <SelectTrigger id="recording-event" className="h-11 sm:max-w-md">
                  <SelectValue placeholder="Vídeo solto (sem evento)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_EVENT_VALUE}>Vídeo solto (sem evento)</SelectItem>
                  {events.map((event) => (
                    <SelectItem key={event.id} value={event.id}>
                      {event.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </section>
        )}

        <section
          aria-labelledby="recording-sale-heading"
          className="border-border/70 flex flex-col gap-3.5 border-t pt-7"
        >
          <div className="flex flex-col gap-1">
            <h2 id="recording-sale-heading" className="text-base font-semibold">
              Venda avulsa
            </h2>
            <p className="text-muted-foreground text-balance text-sm">
              Permita que quem ainda não é membro compre só este vídeo por Pix.
            </p>
          </div>

          <RecordingSaleFields
            hasPayoutDetails={hasPayoutDetails}
            forSale={forSale}
            onForSaleChange={(next) => {
              setForSale(next);
              if (!next) clearFieldError("price");
            }}
            priceText={priceText}
            onPriceTextChange={(next) => {
              setPriceText(next);
              clearFieldError("price");
            }}
            disabled={busy}
            priceError={fieldError?.field === "price" ? fieldError.message : null}
            priceInputRef={priceInputRef}
          />
        </section>

        {submitError && (
          <p className="text-destructive text-sm font-medium" role="alert">
            {submitError}
          </p>
        )}

        <div className="border-border/70 flex items-center justify-end gap-3 border-t pt-6">
          <SaveButton
            status={saveStatus}
            size="lg"
            idleLabel={recording ? "Salvar alterações" : "Criar e enviar vídeo"}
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

        <VideoLivePreviewCard
          recordingId={recording?.id ?? areaId}
          coverPath={recording?.coverPath}
          previewUrl={coverPreview}
          title={title}
          durationSeconds={recording?.durationSeconds}
          linkedEventTitle={linkedEventTitle}
          forSale={hasPayoutDetails && forSale}
          priceCents={parsedPriceCents}
        />
      </aside>
    </form>
  );
}

/**
 * Live preview mirroring `MemberVideoCard` + `MemberVideoArt` in the member area's
 * dark look so the creator sees the card update as they fill out details.
 */
function VideoLivePreviewCard({
  recordingId,
  coverPath,
  previewUrl,
  title,
  durationSeconds,
  linkedEventTitle,
  forSale,
  priceCents,
}: {
  recordingId: string;
  coverPath?: string | null;
  previewUrl: string | null;
  title: string;
  durationSeconds?: number;
  linkedEventTitle: string | null;
  forSale: boolean;
  priceCents: number;
}) {
  const trimmedTitle = title.trim();
  const displayTitle = trimmedTitle || "Dê um nome ao vídeo";
  const subtitle = formatRecordingDuration(durationSeconds) ?? "Novo";

  return (
    <div className="dark member-area bg-background text-foreground shadow-surface flex flex-col gap-3.5 rounded-2xl p-4 sm:p-5">
      <div className="flex flex-col gap-2.5">
        <span className="relative block aspect-video w-full overflow-hidden rounded-xl border border-white/10">
          <MemberVideoArt
            recordingId={recordingId}
            coverPath={coverPath}
            previewUrl={previewUrl}
            aspectClassName="size-full"
            sizes="360px"
            className="rounded-none"
          />
        </span>

        <div className="flex flex-col gap-1 px-0.5">
          <p
            className={cn(
              "line-clamp-2 text-base font-semibold leading-snug tracking-[-0.015em] break-words",
              trimmedTitle ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {displayTitle}
          </p>
          <p className="text-muted-foreground truncate text-sm tabular-nums">{subtitle}</p>
        </div>
      </div>

      <div className="border-border/80 flex flex-col gap-1.5 border-t pt-3 text-[13px] text-muted-foreground">
        {linkedEventTitle && (
          <span className="flex items-center gap-2">
            <CalendarDays className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{linkedEventTitle}</span>
          </span>
        )}
        <span className="flex items-center gap-2">
          {forSale ? (
            <>
              <Tag className="size-3.5 shrink-0" aria-hidden />
              <span className="tabular-nums">
                {priceCents > 0
                  ? `Avulso por ${formatBRL(priceCents)}`
                  : "Venda avulsa ativada"}
              </span>
            </>
          ) : (
            <>
              <Users className="size-3.5 shrink-0" aria-hidden />
              <span>Exclusivo para membros</span>
            </>
          )}
        </span>
      </div>
    </div>
  );
}
