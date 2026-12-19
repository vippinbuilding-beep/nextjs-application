"use client";

import {
  ArrowDown,
  ArrowUp,
  Film,
  ImagePlus,
  Play,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type * as TusNamespace from "tus-js-client";

import {
  MEMBER_AREA_MEDIA_LIMITS,
  type CompleteMediaUploadRequest,
  type CreateMediaUploadRequest,
  type CreateMediaUploadResponse,
  type ListMediaResponse,
  type ReorderMediaRequest,
} from "@/lib/member-area/media-contract";
import { toast } from "@/lib/toast";
import type { MemberAreaMedia } from "@vippin/core/models/member-area";
import { supabase } from "@vippin/supabase/client/client";
import { MEMBER_AREA_MEDIA_BUCKET } from "@vippin/supabase/constants/buckets";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { FormSection } from "@vippin/ui/page-shell";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { Loading } from "@vippin/ui/loading";
import { CROP_COVER, useImageCrop } from "@/components/ui/image-crop-dialog";

interface MemberAreaGalleryEditorProps {
  areaId: string;
}

type UploadPhase =
  | { kind: "idle" }
  | { kind: "uploading"; fileName: string; progressPercent: number | null };

const ACCEPT_MEDIA = [
  ...MEMBER_AREA_MEDIA_LIMITS.imageMimes,
  ...MEMBER_AREA_MEDIA_LIMITS.videoMimes,
].join(",");

const TUS_CHUNK_SIZE_BYTES = 6 * 1024 * 1024;

function formatMB(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function defaultAltFromFileName(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .trim()
    .slice(0, MEMBER_AREA_MEDIA_LIMITS.altMax);
}

function validateMediaFile(
  file: File
): { ok: true; mediaKind: MemberAreaMedia["kind"] } | { ok: false; error: string } {
  const isImage = (MEMBER_AREA_MEDIA_LIMITS.imageMimes as readonly string[]).includes(
    file.type
  );
  if (isImage) {
    if (file.size > MEMBER_AREA_MEDIA_LIMITS.imageMaxBytes) {
      return {
        ok: false,
        error: `A imagem pode ter no máximo ${formatMB(MEMBER_AREA_MEDIA_LIMITS.imageMaxBytes)}.`,
      };
    }
    return { ok: true, mediaKind: "image" };
  }

  const isVideo = (MEMBER_AREA_MEDIA_LIMITS.videoMimes as readonly string[]).includes(
    file.type
  );
  if (isVideo) {
    if (file.size > MEMBER_AREA_MEDIA_LIMITS.videoMaxBytes) {
      return {
        ok: false,
        error: `O vídeo pode ter no máximo ${formatMB(MEMBER_AREA_MEDIA_LIMITS.videoMaxBytes)}.`,
      };
    }
    return { ok: true, mediaKind: "video" };
  }

  return {
    ok: false,
    error: "Envie uma imagem (JPG, PNG ou WEBP) ou um vídeo MP4.",
  };
}

async function readFriendlyError(
  response: Response,
  fallback: string
): Promise<string> {
  if (response.status === 404 || response.status === 405 || response.status === 501) {
    return "A galeria ainda não está disponível no servidor. Tente novamente em breve.";
  }
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error || fallback;
}

/**
 * Editor da galeria da área de membros no painel do criador:
 * lista miniaturas, envia imagens (signed URL) e vídeos MP4 (TUS),
 * remove, reordena (subir/descer) e edita texto alternativo.
 */
export function MemberAreaGalleryEditor({ areaId }: MemberAreaGalleryEditorProps) {
  const { withCrop, cropDialog } = useImageCrop();
  const inputRef = useRef<HTMLInputElement>(null);
  const tusUploadRef = useRef<TusNamespace.Upload | null>(null);

  const [items, setItems] = useState<MemberAreaMedia[]>([]);
  const [altDrafts, setAltDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [uploadPhase, setUploadPhase] = useState<UploadPhase>({ kind: "idle" });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);

  const syncDrafts = useCallback((nextItems: MemberAreaMedia[]) => {
    setAltDrafts(
      Object.fromEntries(nextItems.map((item) => [item.id, item.alt]))
    );
  }, []);

  const loadGallery = useCallback(async () => {
    setLoadError(null);
    try {
      const response = await fetch(`/api/member-areas/${areaId}/media`);
      if (!response.ok) {
        throw new Error(
          await readFriendlyError(response, "Não foi possível carregar a galeria.")
        );
      }
      const data = (await response.json()) as ListMediaResponse;
      const nextItems = Array.isArray(data.items) ? data.items : [];
      setItems(nextItems);
      syncDrafts(nextItems);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Não foi possível carregar a galeria."
      );
    } finally {
      setLoading(false);
    }
  }, [areaId, syncDrafts]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  useEffect(() => {
    return () => {
      void tusUploadRef.current?.abort();
    };
  }, []);

  async function uploadVideoWithTus(
    file: File,
    tusEndpoint: string,
    objectPath: string
  ): Promise<void> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) {
      throw new Error("Sua sessão expirou. Entre de novo para enviar o vídeo.");
    }

    const tus = await import("tus-js-client");

    await new Promise<void>((resolve, reject) => {
      const upload = new tus.Upload(file, {
        endpoint: tusEndpoint,
        retryDelays: [0, 3000, 5000, 10000],
        headers: {
          authorization: `Bearer ${session.access_token}`,
          "x-upsert": "true",
        },
        uploadDataDuringCreation: true,
        removeFingerprintOnSuccess: true,
        metadata: {
          bucketName: MEMBER_AREA_MEDIA_BUCKET,
          objectName: objectPath,
          contentType: file.type,
          cacheControl: "3600",
        },
        chunkSize: TUS_CHUNK_SIZE_BYTES,
        onProgress: (bytesUploaded, bytesTotal) => {
          const percent =
            bytesTotal > 0 ? Math.min(100, Math.round((bytesUploaded / bytesTotal) * 100)) : 0;
          setUploadPhase({
            kind: "uploading",
            fileName: file.name,
            progressPercent: percent,
          });
        },
        onError: (err) => {
          tusUploadRef.current = null;
          reject(
            new Error(err.message || "O envio do vídeo foi interrompido. Tente de novo.")
          );
        },
        onSuccess: () => {
          tusUploadRef.current = null;
          resolve();
        },
      });

      tusUploadRef.current = upload;
      upload.start();
    });
  }

  async function handleFileSelected(file: File) {
    setActionError(null);

    if (items.length >= MEMBER_AREA_MEDIA_LIMITS.maxItems) {
      const message = `Você pode adicionar no máximo ${MEMBER_AREA_MEDIA_LIMITS.maxItems} mídias na galeria.`;
      setActionError(message);
      toast.error(message);
      return;
    }

    const validation = validateMediaFile(file);
    if (!validation.ok) {
      setActionError(validation.error);
      toast.error(validation.error);
      return;
    }

    setUploadPhase({
      kind: "uploading",
      fileName: file.name,
      progressPercent: validation.mediaKind === "video" ? 0 : null,
    });

    try {
      const uploadRequest: CreateMediaUploadRequest = {
        kind: validation.mediaKind,
        mime: file.type,
        sizeBytes: file.size,
      };
      const prepareResponse = await fetch(
        `/api/member-areas/${areaId}/media/upload-url`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(uploadRequest),
        }
      );
      if (!prepareResponse.ok) {
        throw new Error(
          await readFriendlyError(prepareResponse, "Não foi possível iniciar o envio.")
        );
      }

      const prepared = (await prepareResponse.json()) as CreateMediaUploadResponse;

      if (validation.mediaKind === "image") {
        if (!prepared.signedUploadToken) {
          throw new Error("O servidor não retornou o token para enviar a imagem.");
        }
        const { error: storageError } = await supabase.storage
          .from(MEMBER_AREA_MEDIA_BUCKET)
          .uploadToSignedUrl(prepared.path, prepared.signedUploadToken, file, {
            contentType: file.type,
          });
        if (storageError) {
          throw new Error("Não foi possível enviar a imagem. Tente novamente.");
        }
      } else {
        if (!prepared.tusEndpoint) {
          throw new Error("O servidor não retornou o endereço para enviar o vídeo.");
        }
        await uploadVideoWithTus(file, prepared.tusEndpoint, prepared.path);
      }

      const completeBody: CompleteMediaUploadRequest = {
        alt: defaultAltFromFileName(file.name) || "Mídia da área de membros",
      };
      const completeResponse = await fetch(
        `/api/member-areas/${areaId}/media/${prepared.mediaId}/complete`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(completeBody),
        }
      );
      if (!completeResponse.ok) {
        throw new Error(
          await readFriendlyError(completeResponse, "Não foi possível finalizar o envio.")
        );
      }

      await loadGallery();
      toast.success(
        validation.mediaKind === "video"
          ? "Vídeo adicionado à galeria."
          : "Imagem adicionada à galeria."
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Não foi possível enviar o arquivo.";
      setActionError(message);
      toast.error(message);
    } finally {
      setUploadPhase({ kind: "idle" });
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    // Videos pass straight through; images open the crop step first.
    if (file) withCrop(CROP_COVER, (picked) => picked && void handleFileSelected(picked))(file);
  }

  async function handleRemove(mediaId: string) {
    if (busyId || reordering || uploadPhase.kind !== "idle") return;
    setActionError(null);
    setBusyId(mediaId);
    try {
      const response = await fetch(`/api/member-areas/${areaId}/media/${mediaId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new Error(
          await readFriendlyError(response, "Não foi possível remover a mídia.")
        );
      }
      const nextItems = items.filter((item) => item.id !== mediaId);
      setItems(nextItems);
      syncDrafts(nextItems);
      toast.success("Mídia removida.");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Não foi possível remover a mídia.";
      setActionError(message);
      toast.error(message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (
      targetIndex < 0 ||
      targetIndex >= items.length ||
      reordering ||
      busyId !== null ||
      uploadPhase.kind !== "idle"
    ) {
      return;
    }

    const previous = items;
    const reordered = [...items];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    setItems(reordered);
    setActionError(null);
    setReordering(true);
    try {
      const body: ReorderMediaRequest = { ids: reordered.map((item) => item.id) };
      const response = await fetch(`/api/member-areas/${areaId}/media/order`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        throw new Error(
          await readFriendlyError(response, "Não foi possível reordenar a galeria.")
        );
      }
    } catch (err) {
      setItems(previous);
      const message =
        err instanceof Error ? err.message : "Não foi possível reordenar a galeria.";
      setActionError(message);
      toast.error(message);
    } finally {
      setReordering(false);
    }
  }

  async function handleSaveAlt(item: MemberAreaMedia) {
    const nextAlt = (altDrafts[item.id] ?? "").trim();
    if (nextAlt === item.alt || busyId !== null) return;

    setActionError(null);
    setBusyId(item.id);
    try {
      const response = await fetch(`/api/member-areas/${areaId}/media/${item.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ alt: nextAlt }),
      });
      if (!response.ok) {
        throw new Error(
          await readFriendlyError(
            response,
            "Não foi possível salvar o texto alternativo."
          )
        );
      }
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, alt: nextAlt } : entry
        )
      );
      toast.success("Texto alternativo salvo.");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Não foi possível salvar o texto alternativo.";
      setActionError(message);
      toast.error(message);
    } finally {
      setBusyId(null);
    }
  }

  const isUploading = uploadPhase.kind === "uploading";
  const limitReached = items.length >= MEMBER_AREA_MEDIA_LIMITS.maxItems;

  return (
    <Card className="px-6 py-6 sm:px-10 sm:py-8">
      <FormSection
        title="Galeria da página pública"
        description={`Até ${MEMBER_AREA_MEDIA_LIMITS.maxItems} imagens (JPG, PNG ou WEBP até ${formatMB(MEMBER_AREA_MEDIA_LIMITS.imageMaxBytes)}) ou vídeos MP4 (até ${formatMB(MEMBER_AREA_MEDIA_LIMITS.videoMaxBytes)}).`}
      >
        {cropDialog}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_MEDIA}
          onChange={handleFileChange}
          disabled={isUploading || limitReached}
          className="sr-only"
        />

        <Button
          type="button"
          variant="outline"
          className="w-fit"
          disabled={isUploading || limitReached}
          onClick={() => inputRef.current?.click()}
        >
          <ImagePlus className="size-4" aria-hidden />
          Adicionar imagem ou vídeo
        </Button>

      {isUploading && (
        <div className="border-border flex flex-col gap-3 rounded-2xl border p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="truncate text-sm font-medium">{uploadPhase.fileName}</p>
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
              {uploadPhase.progressPercent !== null
                ? `${uploadPhase.progressPercent}%`
                : "Enviando..."}
            </span>
          </div>
          {uploadPhase.progressPercent !== null && (
            <div
              className="bg-muted h-2 w-full overflow-hidden rounded-full"
              role="progressbar"
              aria-valuenow={uploadPhase.progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progresso do envio"
            >
              <div
                className="bg-primary h-full w-full origin-left rounded-full transition-transform duration-150 ease-out"
                style={{ transform: `scaleX(${uploadPhase.progressPercent / 100})` }}
              />
            </div>
          )}
        </div>
      )}

      {actionError && (
        <p className="text-destructive text-sm" role="alert">
          {actionError}
        </p>
      )}

      {loading ? (
        <Loading className="text-muted-foreground size-5" />
      ) : loadError ? (
        <p className="text-muted-foreground text-sm" role="status">
          {loadError}
        </p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Enquanto a galeria estiver vazia, a página pública mostra a capa da área.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {items.map((item, index) => {
            const thumb = item.kind === "video" ? item.posterSrc : item.src;
            const draftAlt = altDrafts[item.id] ?? item.alt;
            const altDirty = draftAlt.trim() !== item.alt;
            const itemBusy = busyId === item.id || reordering || isUploading;

            return (
              <li
                key={item.id}
                className="border-border flex flex-col gap-3 rounded-2xl border p-3.5"
              >
                <div className="bg-secondary relative aspect-video w-full overflow-hidden rounded-xl">
                  {thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- URL assinada do Storage.
                    <img
                      src={thumb}
                      alt={item.alt}
                      className="absolute inset-0 size-full object-cover"
                    />
                  ) : (
                    <span className="text-muted-foreground absolute inset-0 flex items-center justify-center">
                      <Film className="size-7" aria-hidden />
                    </span>
                  )}
                  {item.kind === "video" && (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <span className="bg-background/90 text-foreground flex size-9 items-center justify-center rounded-full">
                        <Play
                          className="size-4 translate-x-px fill-current"
                          aria-hidden
                        />
                      </span>
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`gallery-alt-${item.id}`} className="text-xs">
                    Texto alternativo
                  </Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id={`gallery-alt-${item.id}`}
                      value={draftAlt}
                      onChange={(e) =>
                        setAltDrafts((prev) => ({
                          ...prev,
                          [item.id]: e.target.value.slice(
                            0,
                            MEMBER_AREA_MEDIA_LIMITS.altMax
                          ),
                        }))
                      }
                      maxLength={MEMBER_AREA_MEDIA_LIMITS.altMax}
                      placeholder="Descreva a imagem ou o vídeo"
                      disabled={itemBusy}
                    />
                    {altDirty && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={itemBusy}
                        onClick={() => void handleSaveAlt(item)}
                      >
                        Salvar
                      </Button>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      disabled={index === 0 || itemBusy}
                      aria-label="Subir mídia"
                      onClick={() => void handleMove(index, -1)}
                    >
                      <ArrowUp className="size-4" aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      disabled={index === items.length - 1 || itemBusy}
                      aria-label="Descer mídia"
                      onClick={() => void handleMove(index, 1)}
                    >
                      <ArrowDown className="size-4" aria-hidden />
                    </Button>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={itemBusy}
                    onClick={() => void handleRemove(item.id)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                    Remover
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      </FormSection>
    </Card>
  );
}
