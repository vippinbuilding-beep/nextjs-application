"use client";

import { ImagePlus, UploadCloud, X } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";

import { cn } from "@vippin/ui/lib/utils";

interface CoverDropzoneProps {
  id: string;
  accept: string;
  disabled?: boolean;
  file: File | null;
  onFileChange: (file: File | null) => void;
  /** Local object URL of the selected file, or existing cover URL when editing. */
  previewUrl: string | null;
  /** Label shown on the filled preview when using an already uploaded cover. */
  existingLabel?: string | null;
  validate?: (file: File) => string | null;
  onValidationError?: (message: string | null) => void;
  hint?: string;
  className?: string;
}

/**
 * Large 16:9 drag-and-drop cover area. As soon as an image is chosen or dropped,
 * the preview takes over the exact slot with drag-to-replace and clean actions.
 */
export function CoverDropzone({
  id,
  accept,
  disabled = false,
  file,
  onFileChange,
  previewUrl,
  existingLabel,
  validate,
  onValidationError,
  hint,
  className,
}: CoverDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function openPicker() {
    if (disabled) return;
    inputRef.current?.click();
  }

  function applyFile(selected: File | null) {
    if (!selected) {
      onFileChange(null);
      onValidationError?.(null);
      return;
    }

    const problem = validate?.(selected) ?? null;
    if (problem) {
      onValidationError?.(problem);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    onValidationError?.(null);
    onFileChange(selected);
  }

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    applyFile(e.target.files?.[0] ?? null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function handleDragEnter(e: React.DragEvent) {
    e.preventDefault();
    if (!disabled) setDragging(true);
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    if (!disabled) setDragging(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragging(false);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    applyFile(e.dataTransfer.files?.[0] ?? null);
  }

  function handleClear() {
    onFileChange(null);
    onValidationError?.(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  const hasImage = Boolean(previewUrl);
  const caption = file ? file.name : (existingLabel ?? "Capa atual");

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        className="sr-only"
        onChange={handleInputChange}
      />

      {hasImage && previewUrl ? (
        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={cn(
            "ease-spring-soft relative aspect-video w-full overflow-hidden rounded-xl bg-muted transition-transform duration-200",
            dragging && "scale-[0.99] ring-2 ring-foreground",
          )}
        >
          <Image
            key={previewUrl}
            src={previewUrl}
            alt="Prévia da capa"
            fill
            sizes="(min-width: 1024px) 600px, 100vw"
            unoptimized
            className="animate-[pop_240ms_var(--spring-soft)_both] object-cover"
          />

          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/80 via-black/35 to-transparent"
          />

          {dragging && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/60 text-sm font-medium text-white">
              Solte para trocar a capa
            </div>
          )}

          <div className="absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-center justify-between gap-2">
            <span className="max-w-[55%] truncate text-[13px] font-medium text-white/95">
              {caption}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={disabled}
                onClick={openPicker}
                className="interactive-press inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-black/75 px-3 text-[13px] font-medium text-white outline-none transition-colors hover:bg-black/90 focus-visible:ring-4 focus-visible:ring-white/40 disabled:pointer-events-none disabled:opacity-50"
              >
                <UploadCloud className="size-3.5" aria-hidden />
                Trocar
              </button>
              {file && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={handleClear}
                  className="interactive-press inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-black/75 px-3 text-[13px] font-medium text-white outline-none transition-colors hover:bg-black/90 focus-visible:ring-4 focus-visible:ring-white/40 disabled:pointer-events-none disabled:opacity-50"
                >
                  <X className="size-3.5" aria-hidden />
                  Remover
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={openPicker}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={cn(
            "ease-spring-soft flex aspect-video w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 px-6 py-8 text-center outline-none transition-[color,background-color,border-color,transform] duration-200",
            "mouse:hover:border-foreground/45 mouse:hover:bg-muted/55",
            "focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/20 active:scale-[0.99]",
            "disabled:pointer-events-none disabled:opacity-50",
            dragging && "scale-[0.99] border-foreground bg-muted/70",
          )}
        >
          <span className="bg-background border-border text-muted-foreground flex size-11 items-center justify-center rounded-xl border">
            <ImagePlus className="size-5" aria-hidden />
          </span>
          <span className="flex flex-col gap-1">
            <span className="text-foreground text-sm font-medium">
              Arraste uma capa ou clique para escolher
            </span>
            {hint && (
              <span className="text-muted-foreground text-balance text-[13px]">{hint}</span>
            )}
          </span>
        </button>
      )}

      {hasImage && hint && (
        <p className="text-muted-foreground text-[13px]">{hint}</p>
      )}
    </div>
  );
}
