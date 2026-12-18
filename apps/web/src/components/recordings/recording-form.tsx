"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { RecordingCover } from "@/components/recordings/recording-cover";
import { RecordingSaleFields } from "@/components/recordings/recording-sale-fields";
import { ImageUploadField } from "@/components/ui/file-upload-field";
import { uploadRecordingCover } from "@/lib/recordings/format";
import { saveRecording } from "@/lib/recordings/save-recording";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import { toast } from "@/lib/toast";
import { centsToReaisInput, parseReaisToCents } from "@vippin/core/domain/money";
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
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { FormSection } from "@vippin/ui/page-shell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@vippin/ui/select";
import { Textarea } from "@vippin/ui/textarea";

const NO_EVENT_VALUE = "__none__";
const COVER_MAX_BYTES = 5 * 1024 * 1024;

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
  const router = useRouter();

  const [title, setTitle] = useState(recording?.title ?? "");
  const [description, setDescription] = useState(recording?.description ?? "");
  const [eventId, setEventId] = useState<string>(recording?.eventId ?? NO_EVENT_VALUE);
  const [forSale, setForSale] = useState(recording?.forSale ?? false);
  const [priceText, setPriceText] = useState(
    recording?.priceCents ? centsToReaisInput(recording.priceCents) : ""
  );
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Criada numa tentativa em que um passo seguinte (venda, capa) falhou: o
  // próximo envio atualiza esta em vez de criar outra.
  const [created, setCreated] = useState<Recording | null>(null);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreview(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  async function handleSubmit(formEvent: React.FormEvent) {
    formEvent.preventDefault();

    // Sem os dados para receber os campos de venda não aparecem: aí salvar
    // não mexe na venda nem valida preço.
    const priceCents = hasPayoutDetails && forSale ? parseReaisToCents(priceText) : null;

    const problem =
      validateRecordingTitle(title) ??
      validateRecordingDescription(description) ??
      (hasPayoutDetails ? validateRecordingPrice(forSale, priceCents) : null);

    if (problem) {
      setError(problem);
      return;
    }

    setError(null);
    setSubmitting(true);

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

      if (recording) {
        toast.success("Alterações salvas.");
        onSaved?.(saved);
        setSubmitting(false);
      } else {
        toast.success("Gravação criada. Agora envie o arquivo do vídeo.");
        router.push(`/painel/membros/gravacoes/${saved.id}`);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Não foi possível salvar a gravação.";
      setError(message);
      toast.error(message);
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={(formEvent) => void handleSubmit(formEvent)} className="flex flex-col gap-6">
      <Card className="px-6 py-6 sm:px-10 sm:py-8">
        <FormSection
          title="Sobre a gravação"
          description="Você pode editar título e descrição quando quiser."
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="recording-title">Título</Label>
            <Input
              id="recording-title"
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, RECORDING_LIMITS.titleMaxLength))}
              maxLength={RECORDING_LIMITS.titleMaxLength}
              placeholder="Ex.: Aula 01 — Como estruturar seu portfólio"
              required
              disabled={submitting}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="recording-description">Descrição (opcional)</Label>
            <Textarea
              id="recording-description"
              value={description}
              onChange={(e) =>
                setDescription(e.target.value.slice(0, RECORDING_LIMITS.descriptionMaxLength))
              }
              className="min-h-32"
              maxLength={RECORDING_LIMITS.descriptionMaxLength}
              placeholder="Resumo do conteúdo, capítulos, materiais citados."
              disabled={submitting}
            />
            <p className="text-muted-foreground text-right text-xs tabular-nums">
              {description.length}/{RECORDING_LIMITS.descriptionMaxLength}
            </p>
          </div>

          {events.length > 0 && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="recording-event">Evento de origem (opcional)</Label>
              <Select
                value={eventId}
                onValueChange={setEventId}
                disabled={submitting}
              >
                <SelectTrigger id="recording-event" className="sm:max-w-md">
                  <SelectValue placeholder="Gravação solta (sem evento)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_EVENT_VALUE}>Gravação solta (sem evento)</SelectItem>
                  {events.map((event) => (
                    <SelectItem key={event.id} value={event.id}>
                      {event.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-sm">
                Se ligada a um evento, aparece um atalho “Assistir gravação” na agenda.
              </p>
            </div>
          )}
        </FormSection>

        <FormSection
          title="Capa"
          description="Aparece na aba de gravações e na página pública."
        >
          {(coverPreview || recording?.coverPath) && (
            <RecordingCover
              recordingId={recording?.id ?? "novo"}
              coverPath={recording?.coverPath}
              previewUrl={coverPreview}
              className="max-w-md"
            />
          )}
          <ImageUploadField
            id="recording-cover"
            accept={RECORDING_COVER_ACCEPT}
            file={coverFile}
            onFileChange={setCoverFile}
            validate={validateCoverFile}
            onValidationError={setError}
            existingFileName={recording?.coverPath && !coverFile ? "Capa atual" : null}
            hint="PNG, JPG ou WEBP até 5 MB, na horizontal (16:9)."
            disabled={submitting}
          />
        </FormSection>

        <FormSection
          title="Venda avulsa"
          description="Permita que quem ainda não é membro compre só esta gravação por Pix."
        >
          <RecordingSaleFields
            hasPayoutDetails={hasPayoutDetails}
            forSale={forSale}
            onForSaleChange={setForSale}
            priceText={priceText}
            onPriceTextChange={setPriceText}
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
          {submitting
            ? "Salvando..."
            : recording
              ? "Salvar alterações"
              : "Criar e enviar vídeo"}
        </Button>
      </div>
    </form>
  );
}
