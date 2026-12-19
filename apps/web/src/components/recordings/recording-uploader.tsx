"use client";

import { CheckCircle2, ChevronDown, HardDrive, Pause, Play, RefreshCw, Upload } from "lucide-react";
import { downloadDriveVideo, drivePickerConfig, pickDriveVideo } from "@/lib/google-drive/picker";
import { useCallback, useEffect, useRef, useState } from "react";
import * as tus from "tus-js-client";

import type {
  RecordingCompleteRequest,
  RecordingCompleteResponse,
  RecordingUploadRequest,
  RecordingUploadResponse,
} from "@/lib/recordings/api-contract";
import { formatFileSize, readRecordingApiError } from "@/lib/recordings/format";
import { toast } from "@/lib/toast";
import {
  RECORDING_VIDEO_ACCEPT,
  canReplaceRecordingVideo,
  validateRecordingFile,
} from "@vippin/core/domain/recording";
import type { RecordingStatus } from "@vippin/core/models/recording";
import { supabase } from "@vippin/supabase/client/client";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { cn } from "@vippin/ui/lib/utils";

interface RecordingUploaderProps {
  recordingId: string;
  status: RecordingStatus;
  /** Publicada: o vídeo só pode ser trocado depois de despublicar. */
  published: boolean;
  sizeBytes?: number;
  onCompleted: (result: { status: RecordingStatus; durationSeconds: number | null; sizeBytes: number }) => void;
}

type UploadState =
  | { phase: "idle" }
  | { phase: "preparing"; file: File }
  | { phase: "uploading"; file: File; bytesUploaded: number; bytesTotal: number }
  | { phase: "paused"; file: File; bytesUploaded: number; bytesTotal: number }
  | { phase: "completing"; file: File }
  | { phase: "done"; fileName: string; sizeBytes: number }
  | { phase: "error"; message: string; file: File | null };

/** Reads video duration in seconds from a local File via an off-DOM video element. */
function readVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";

    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.removeAttribute("src");
      video.load();
    };

    video.onloadedmetadata = () => {
      const duration =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.round(video.duration)
          : null;
      cleanup();
      resolve(duration);
    };

    video.onerror = () => {
      cleanup();
      resolve(null);
    };

    video.src = url;
  });
}

/**
 * Resumable MP4 uploader powered by `tus-js-client` (6 MB chunks).
 * Loaded dynamically via `next/dynamic` so `tus-js-client` never enters the main bundle.
 */
export function RecordingUploader({
  recordingId,
  status,
  published,
  sizeBytes,
  onCompleted,
}: RecordingUploaderProps) {
  const canReplace = canReplaceRecordingVideo({ status, published });
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<tus.Upload | null>(null);
  const [uploadState, setUploadState] = useState<UploadState>({ phase: "idle" });
  const [guideOpen, setGuideOpen] = useState(false);
  const driveConfig = drivePickerConfig();
  const [driveDownload, setDriveDownload] = useState<{ name: string; percent: number } | null>(null);

  useEffect(() => {
    return () => {
      void uploadRef.current?.abort();
    };
  }, []);

  const startUpload = useCallback(
    async (file: File) => {
      const validationError = validateRecordingFile(file);
      if (validationError) {
        setUploadState({ phase: "error", message: validationError, file: null });
        toast.error(validationError);
        return;
      }

      setUploadState({ phase: "preparing", file });

      try {
        const durationPromise = readVideoDuration(file);

        const requestBody: RecordingUploadRequest = {
          fileName: file.name,
          sizeBytes: file.size,
          mimeType: file.type,
        };
        const prepareResponse = await fetch(`/api/recordings/${recordingId}/upload`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(requestBody),
        });
        if (!prepareResponse.ok) {
          throw new Error(
            await readRecordingApiError(prepareResponse, "Não foi possível preparar o envio.")
          );
        }

        const { tusEndpoint, bucket, objectPath, chunkSizeBytes } =
          (await prepareResponse.json()) as RecordingUploadResponse;

        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) {
          throw new Error("Sua sessão expirou. Entre de novo para enviar o vídeo.");
        }

        const upload = new tus.Upload(file, {
          endpoint: tusEndpoint,
          retryDelays: [0, 3000, 5000, 10000, 20000],
          headers: {
            authorization: `Bearer ${session.access_token}`,
            "x-upsert": "true",
          },
          uploadDataDuringCreation: true,
          removeFingerprintOnSuccess: true,
          metadata: {
            bucketName: bucket,
            objectName: objectPath,
            contentType: file.type,
            cacheControl: "3600",
          },
          chunkSize: chunkSizeBytes,
          onError: (err) => {
            setUploadState({
              phase: "error",
              message: err.message || "O envio foi interrompido. Tente retomar.",
              file,
            });
          },
          onProgress: (bytesUploaded, bytesTotal) => {
            setUploadState({
              phase: "uploading",
              file,
              bytesUploaded,
              bytesTotal,
            });
          },
          onSuccess: () => {
            void (async () => {
              setUploadState({ phase: "completing", file });
              try {
                const durationSeconds = await durationPromise;
                const completeBody: RecordingCompleteRequest = { durationSeconds };
                const completeResponse = await fetch(`/api/recordings/${recordingId}/complete`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify(completeBody),
                });
                if (!completeResponse.ok) {
                  throw new Error(
                    await readRecordingApiError(
                      completeResponse,
                      "Não foi possível finalizar o vídeo."
                    )
                  );
                }
                const { status: nextStatus } =
                  (await completeResponse.json()) as RecordingCompleteResponse;

                uploadRef.current = null;
                setUploadState({
                  phase: "done",
                  fileName: file.name,
                  sizeBytes: file.size,
                });
                toast.success("Vídeo pronto! Agora você já pode publicar.");
                onCompleted({
                  status: nextStatus,
                  durationSeconds,
                  sizeBytes: file.size,
                });
              } catch (err) {
                const message =
                  err instanceof Error ? err.message : "Não foi possível finalizar o vídeo.";
                setUploadState({ phase: "error", message, file });
                toast.error(message);
              }
            })();
          },
        });

        uploadRef.current = upload;

        const previousUploads = await upload.findPreviousUploads();
        if (previousUploads.length > 0) {
          upload.resumeFromPreviousUpload(previousUploads[0]);
        }

        setUploadState({
          phase: "uploading",
          file,
          bytesUploaded: 0,
          bytesTotal: file.size,
        });
        upload.start();
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Não foi possível iniciar o envio do vídeo.";
        setUploadState({ phase: "error", message, file });
        toast.error(message);
      }
    },
    [recordingId, onCompleted]
  );

  async function handleDrivePick() {
    if (!driveConfig || driveDownload) return;
    try {
      const picked = await pickDriveVideo(driveConfig);
      if (!picked) return;
      setDriveDownload({ name: picked.file.name, percent: 0 });
      const file = await downloadDriveVideo(picked, (percent) =>
        setDriveDownload({ name: picked.file.name, percent }),
      );
      setDriveDownload(null);
      void startUpload(file);
    } catch (err) {
      setDriveDownload(null);
      toast.error(err instanceof Error ? err.message : "Não foi possível trazer o vídeo do Drive.");
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      void startUpload(file);
    }
  }

  async function handlePause() {
    if (uploadState.phase !== "uploading" || !uploadRef.current) return;
    await uploadRef.current.abort();
    setUploadState({
      phase: "paused",
      file: uploadState.file,
      bytesUploaded: uploadState.bytesUploaded,
      bytesTotal: uploadState.bytesTotal,
    });
  }

  function handleResume() {
    if (uploadState.phase !== "paused" || !uploadRef.current) return;
    setUploadState({
      phase: "uploading",
      file: uploadState.file,
      bytesUploaded: uploadState.bytesUploaded,
      bytesTotal: uploadState.bytesTotal,
    });
    uploadRef.current.start();
  }

  const progressRatio =
    uploadState.phase === "uploading" || uploadState.phase === "paused"
      ? uploadState.bytesTotal > 0
        ? Math.min(1, uploadState.bytesUploaded / uploadState.bytesTotal)
        : 0
      : uploadState.phase === "completing" || uploadState.phase === "done"
        ? 1
        : 0;

  const progressPercent = Math.round(progressRatio * 100);
  const isBusy =
    uploadState.phase === "preparing" ||
    uploadState.phase === "uploading" ||
    uploadState.phase === "completing";

  return (
    <Card className="flex flex-col gap-6 px-6 py-6 sm:px-10 sm:py-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold">Arquivo do vídeo</h2>
        <p className="text-muted-foreground text-sm">
          MP4 até 2 GB. Se a conexão cair ou a página recarregar, escolha o mesmo arquivo para
          retomar de onde parou.
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={RECORDING_VIDEO_ACCEPT}
        onChange={handleFileChange}
        className="sr-only"
        disabled={isBusy}
      />

      {status === "ready" && uploadState.phase === "idle" && (
        <div className="bg-muted/50 flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="text-foreground size-5 shrink-0" aria-hidden />
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-medium">Vídeo enviado e pronto</p>
              {sizeBytes ? (
                <p className="text-muted-foreground text-xs">{formatFileSize(sizeBytes)}</p>
              ) : null}
            </div>
          </div>
          {canReplace ? (
            <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
              <RefreshCw className="size-4" />
              Trocar vídeo
            </Button>
          ) : (
            <p className="text-muted-foreground text-sm">Para trocar o arquivo, despublique o vídeo.</p>
          )}
        </div>
      )}

      {status !== "ready" && uploadState.phase === "idle" && (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="border-input hover:bg-muted/40 flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center transition-colors"
        >
          <span className="bg-secondary text-secondary-foreground flex size-12 items-center justify-center rounded-2xl">
            <Upload className="size-5" aria-hidden />
          </span>
          <div className="flex flex-col gap-1">
            <span className="text-base font-medium">Escolher vídeo MP4</span>
            <span className="text-muted-foreground text-sm">Até 2 GB</span>
          </div>
        </button>
      )}

      {driveConfig && uploadState.phase === "idle" && (status !== "ready" || canReplace) && (
        driveDownload ? (
          <div className="flex flex-col gap-2" role="status">
            <p className="truncate text-sm font-medium">
              Trazendo do Google Drive: {driveDownload.name}
            </p>
            <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
              <div
                className="bg-foreground h-full w-full origin-left rounded-full transition-transform duration-150 ease-out"
                style={{ transform: `scaleX(${driveDownload.percent / 100})` }}
              />
            </div>
          </div>
        ) : (
          <Button type="button" variant="outline" className="w-fit self-center" onClick={() => void handleDrivePick()}>
            <HardDrive className="size-4" aria-hidden />
            Escolher do Google Drive
          </Button>
        )
      )}

      {(uploadState.phase === "preparing" ||
        uploadState.phase === "uploading" ||
        uploadState.phase === "paused" ||
        uploadState.phase === "completing") && (
        <div className="flex flex-col gap-4 rounded-2xl border border-border p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{uploadState.file.name}</p>
              <p className="text-muted-foreground text-xs tabular-nums">
                {uploadState.phase === "preparing" && "Preparando envio..."}
                {uploadState.phase === "uploading" &&
                  `${formatFileSize(uploadState.bytesUploaded)} de ${formatFileSize(uploadState.bytesTotal)} (${progressPercent}%)`}
                {uploadState.phase === "paused" &&
                  `Pausado em ${progressPercent}% (${formatFileSize(uploadState.bytesUploaded)} de ${formatFileSize(uploadState.bytesTotal)})`}
                {uploadState.phase === "completing" && "Conferindo vídeo..."}
              </p>
            </div>

            {uploadState.phase === "uploading" && (
              <Button type="button" variant="outline" size="sm" onClick={() => void handlePause()}>
                <Pause className="size-4" />
                Pausar
              </Button>
            )}
            {uploadState.phase === "paused" && (
              <Button type="button" variant="secondary" size="sm" onClick={handleResume}>
                <Play className="size-4" />
                Retomar
              </Button>
            )}
          </div>

          <div
            className="bg-muted h-2 w-full overflow-hidden rounded-full"
            role="progressbar"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progresso do envio do vídeo"
          >
            <div
              className="bg-primary h-full w-full origin-left rounded-full transition-transform duration-150 ease-out"
              style={{ transform: `scaleX(${progressRatio})` }}
            />
          </div>
        </div>
      )}

      {uploadState.phase === "done" && (
        <div className="bg-muted/50 flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="text-foreground size-5 shrink-0" aria-hidden />
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-medium">{uploadState.fileName}</p>
              <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 text-xs">
                <span>{formatFileSize(uploadState.sizeBytes)}</span>
                <span>Pronto para publicar</span>
              </p>
            </div>
          </div>
          {canReplace ? (
            <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
              <RefreshCw className="size-4" />
              Trocar vídeo
            </Button>
          ) : (
            <p className="text-muted-foreground text-sm">Para trocar o arquivo, despublique o vídeo.</p>
          )}
        </div>
      )}

      {uploadState.phase === "error" && (
        <div className="flex flex-col gap-3 rounded-2xl border border-destructive/40 p-4">
          <p className="text-destructive text-sm" role="alert">
            {uploadState.message}
          </p>
          <div className="flex flex-wrap gap-2">
            {uploadState.file && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void startUpload(uploadState.file!)}
              >
                Tentar de novo
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => inputRef.current?.click()}
            >
              Escolher outro arquivo
            </Button>
          </div>
        </div>
      )}

      <div className="border-t border-border pt-4">
        <button
          type="button"
          onClick={() => setGuideOpen((open) => !open)}
          aria-expanded={guideOpen}
          className="text-muted-foreground hover:text-foreground flex w-full cursor-pointer items-center justify-between text-left text-sm font-medium transition-colors"
        >
          <span>Como gravar</span>
          <ChevronDown
            className={cn("size-4 transition-transform", guideOpen && "rotate-180")}
            aria-hidden
          />
        </button>

        {guideOpen && (
          <div className="text-muted-foreground mt-3 flex flex-col gap-3 text-sm leading-relaxed">
            <div>
              <p className="text-foreground font-medium">Pelo Google Meet</p>
              <p>
                Ative a gravação durante o encontro. Quando terminar, o vídeo aparece na pasta
                “Meet Recordings” do seu Google Drive em MP4 — basta baixar e subir aqui.
              </p>
            </div>
            <div>
              <p className="text-foreground font-medium">Pelo OBS Studio</p>
              <p>
                Em Configurações → Saída → Gravação, escolha formato MP4 (codec H.264) em 1080p
                (1920×1080) e taxa em torno de 4.000 a 6.000 kbps para manter boa imagem dentro do
                limite de 2 GB.
              </p>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
