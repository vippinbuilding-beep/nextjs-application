"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  canCropImage,
  clampCropOffset,
  croppedFileName,
  cropOutputSize,
  cropSourceRect,
  pickCropResult,
  scaledCropImage,
  type CropOffset,
  type ImageSize,
} from "@/lib/media/image-crop";
import { Button } from "@vippin/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@vippin/ui/dialog";
import { cn } from "@vippin/ui/lib/utils";

export interface ImageCropAspect {
  label: string;
  value: number;
}

export interface ImageCropOptions {
  /** Shape of the cut; several turn into a choice in the dialog. */
  aspects: ImageCropAspect[];
  /** Round frame (profile photo); the saved file stays square. */
  round?: boolean;
  /** Widest file to save, in pixels. */
  maxWidth?: number;
}

export const CROP_COVER: ImageCropOptions = { aspects: [{ label: "16:9", value: 16 / 9 }] };
export const CROP_SQUARE: ImageCropOptions = { aspects: [{ label: "Quadrado", value: 1 }], maxWidth: 1024 };
export const CROP_AVATAR: ImageCropOptions = { ...CROP_SQUARE, round: true };

const MAX_ZOOM = 3;

interface CropRequest {
  file: File;
  url: string;
  options: ImageCropOptions;
  resolve: (file: File | null) => void;
}

function outputType(mime: string): string {
  return mime === "image/png" || mime === "image/webp" ? mime : "image/jpeg";
}

async function renderCrop(
  image: HTMLImageElement,
  file: File,
  aspect: number,
  zoom: number,
  offset: CropOffset,
  maxWidth: number
): Promise<File> {
  const size = { width: image.naturalWidth, height: image.naturalHeight };
  const rect = cropSourceRect(size, aspect, zoom, offset);
  const output = cropOutputSize(rect, aspect, maxWidth);
  const canvas = document.createElement("canvas");
  canvas.width = output.width;
  canvas.height = output.height;
  const context = canvas.getContext("2d");
  if (!context) return file;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, output.width, output.height);
  const encode = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  let blob = await encode(outputType(file.type), 0.9);
  if (!blob) return file;
  // The picker validated the original; never hand over something bigger.
  let decision = pickCropResult(file.size, blob, blob.type === "image/jpeg");
  if (decision === "retry-jpeg") {
    const jpeg = await encode("image/jpeg", 0.85);
    if (!jpeg) return file;
    blob = jpeg;
    decision = pickCropResult(file.size, blob, true);
  }
  if (decision === "keep-original") return file;
  // Use the type the browser really produced (Safari has no WebP encoder).
  return new File([blob], croppedFileName(file.name, blob.type), { type: blob.type, lastModified: Date.now() });
}

/**
 * Crop step for image pickers: `withCrop(options, onFile)` wraps a picker's
 * `onFileChange`, opens the dialog for still images and hands over the cut
 * file (or the original, with "Usar sem recortar"). GIFs pass straight through.
 * Render `cropDialog` once in the component.
 */
export function useImageCrop() {
  const [request, setRequest] = useState<CropRequest | null>(null);
  // The open request, also outside render: a new pick or unmount settles it.
  const openRef = useRef<CropRequest | null>(null);

  const settle = useCallback((file: File | null) => {
    const open = openRef.current;
    if (!open) return;
    openRef.current = null;
    open.resolve(file);
    URL.revokeObjectURL(open.url);
  }, []);

  const cropImage = useCallback(
    (file: File, options: ImageCropOptions) => {
      if (!canCropImage(file.type)) return Promise.resolve<File | null>(file);
      settle(null);
      return new Promise<File | null>((resolve) => {
        const next = { file, url: URL.createObjectURL(file), options, resolve };
        openRef.current = next;
        setRequest(next);
      });
    },
    [settle]
  );

  // Unmounted with the dialog open (e.g. the parent dialog closed).
  useEffect(() => () => settle(null), [settle]);

  const withCrop = useCallback(
    (options: ImageCropOptions, onFile: (file: File | null) => void) => (file: File | null) => {
      if (!file) {
        onFile(null);
        return;
      }
      void cropImage(file, options).then((result) => {
        if (result) onFile(result);
      });
    },
    [cropImage]
  );

  const finish = useCallback(
    (file: File | null) => {
      settle(file);
      setRequest(null);
    },
    [settle]
  );

  const cropDialog = request ? (
    <ImageCropDialog key={request.url} request={request} onFinish={finish} />
  ) : null;

  return { cropImage, withCrop, cropDialog };
}

function ImageCropDialog({
  request,
  onFinish,
}: {
  request: CropRequest;
  onFinish: (file: File | null) => void;
}) {
  const { options } = request;
  const [aspect, setAspect] = useState(options.aspects[0]?.value ?? 1);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<CropOffset>({ x: 0, y: 0 });
  const [natural, setNatural] = useState<ImageSize | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const [saving, setSaving] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const dragRef = useRef<{ pointerId: number; x: number; y: number; start: CropOffset } | null>(null);

  // The dialog mounts in a portal: measure the frame when it shows up.
  const frameRef = useCallback((frame: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!frame) return;
    setFrameWidth(frame.clientWidth);
    const observer = new ResizeObserver(([entry]) => setFrameWidth(entry?.contentRect.width ?? 0));
    observer.observe(frame);
    observerRef.current = observer;
  }, []);

  const clamp = useCallback(
    (next: CropOffset, nextZoom = zoom, nextAspect = aspect) =>
      natural ? clampCropOffset(natural, nextAspect, nextZoom, next) : next,
    [natural, zoom, aspect]
  );

  function changeZoom(next: number) {
    const value = Math.min(MAX_ZOOM, Math.max(1, next));
    setZoom(value);
    setOffset((current) => clamp(current, value));
  }

  function changeAspect(next: number) {
    setAspect(next);
    setOffset((current) => clamp(current, zoom, next));
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, start: offset };
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || frameWidth === 0) return;
    setOffset(
      clamp({
        x: drag.start.x + (event.clientX - drag.x) / frameWidth,
        y: drag.start.y + (event.clientY - drag.y) / frameWidth,
      })
    );
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 0.05 : 0.01;
    const moves: Record<string, CropOffset> = {
      ArrowLeft: { x: step, y: 0 },
      ArrowRight: { x: -step, y: 0 },
      ArrowUp: { x: 0, y: step },
      ArrowDown: { x: 0, y: -step },
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    setOffset((current) => clamp({ x: current.x + move.x, y: current.y + move.y }));
  }

  async function apply() {
    const image = imageRef.current;
    if (!image || !natural) return;
    setSaving(true);
    try {
      onFinish(await renderCrop(image, request.file, aspect, zoom, offset, options.maxWidth ?? 2400));
    } catch {
      onFinish(request.file);
    }
  }

  const scaled = natural ? scaledCropImage(natural, aspect, zoom) : null;
  const imageStyle: React.CSSProperties | undefined =
    scaled && frameWidth > 0
      ? {
          width: scaled.width * frameWidth,
          height: scaled.height * frameWidth,
          left: ((1 - scaled.width) / 2 + offset.x) * frameWidth,
          top: ((1 / aspect - scaled.height) / 2 + offset.y) * frameWidth,
        }
      : undefined;

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onFinish(null)}>
      <DialogContent className="max-w-xl gap-5">
        <DialogHeader>
          <DialogTitle>Ajustar imagem</DialogTitle>
          <DialogDescription className="text-balance">
            Arraste para escolher a parte que aparece e use o zoom para aproximar.
          </DialogDescription>
        </DialogHeader>

        {options.aspects.length > 1 && (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Formato">
            {options.aspects.map((option) => (
              <button
                key={option.label}
                type="button"
                role="radio"
                aria-checked={aspect === option.value}
                onClick={() => changeAspect(option.value)}
                className={cn(
                  "min-h-9 rounded-full border px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
                  aspect === option.value
                    ? "border-foreground bg-foreground text-background"
                    : "border-border mouse:hover:bg-accent"
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}

        <div
          ref={frameRef}
          role="application"
          aria-label="Área do recorte. Arraste ou use as setas para mover."
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
          onWheel={(event) => changeZoom(zoom - event.deltaY * 0.002)}
          className={cn(
            "bg-muted relative w-full cursor-grab touch-none overflow-hidden outline-none select-none focus-visible:ring-4 focus-visible:ring-ring/30 active:cursor-grabbing",
            options.round ? "mx-auto max-w-80 rounded-full" : "rounded-2xl"
          )}
          style={{ aspectRatio: aspect }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob being cropped */}
          <img
            ref={imageRef}
            src={request.url}
            alt=""
            draggable={false}
            onLoad={(event) =>
              setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
            }
            className={cn("pointer-events-none absolute max-w-none", !imageStyle && "invisible")}
            style={imageStyle}
          />
        </div>

        <label className="flex items-center gap-3 text-sm font-medium">
          Zoom
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            onChange={(event) => changeZoom(Number(event.target.value))}
            className="accent-foreground h-2 flex-1 cursor-pointer"
          />
        </label>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => onFinish(request.file)} disabled={saving}>
            Usar sem recortar
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={() => onFinish(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="button" onClick={() => void apply()} disabled={saving || !natural}>
              {saving ? "Recortando..." : "Aplicar"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
