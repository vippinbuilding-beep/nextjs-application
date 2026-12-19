/**
 * Math of the image crop dialog. The frame has width 1 and height 1 / aspect;
 * at zoom 1 the image covers the frame exactly (like `object-fit: cover`), and
 * the offset moves the image center inside the frame, in frame-width units.
 */

export interface ImageSize {
  width: number;
  height: number;
}

export interface CropOffset {
  x: number;
  y: number;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Image size inside the frame (frame width = 1) at this zoom. */
export function scaledCropImage(image: ImageSize, aspect: number, zoom: number): ImageSize {
  const frameHeight = 1 / aspect;
  const cover = Math.max(1 / image.width, frameHeight / image.height);
  const scale = cover * zoom;
  return { width: image.width * scale, height: image.height * scale };
}

/** Keeps the image covering the whole frame: no empty border after a drag. */
export function clampCropOffset(image: ImageSize, aspect: number, zoom: number, offset: CropOffset): CropOffset {
  const size = scaledCropImage(image, aspect, zoom);
  const maxX = Math.max(0, (size.width - 1) / 2);
  const maxY = Math.max(0, (size.height - 1 / aspect) / 2);
  const clamp = (value: number, max: number) => Math.min(max, Math.max(-max, value)) + 0;
  return { x: clamp(offset.x, maxX), y: clamp(offset.y, maxY) };
}

/** Area of the original image, in pixels, that the frame shows. */
export function cropSourceRect(image: ImageSize, aspect: number, zoom: number, offset: CropOffset): CropRect {
  const { x, y } = clampCropOffset(image, aspect, zoom, offset);
  const size = scaledCropImage(image, aspect, zoom);
  const pixelsPerUnit = image.width / size.width;
  const left = (size.width - 1) / 2 - x;
  const top = (size.height - 1 / aspect) / 2 - y;
  const width = Math.round(pixelsPerUnit);
  const height = Math.round(pixelsPerUnit / aspect);
  return {
    x: Math.min(image.width - width, Math.max(0, Math.round(left * pixelsPerUnit))),
    y: Math.min(image.height - height, Math.max(0, Math.round(top * pixelsPerUnit))),
    width,
    height,
  };
}

/** Size of the file to save: the cut itself, shrunk to `maxWidth` if larger. */
export function cropOutputSize(rect: CropRect, aspect: number, maxWidth: number): ImageSize {
  const width = Math.min(rect.width, maxWidth);
  return { width, height: Math.round(width / aspect) };
}

/** GIFs keep their animation (no crop); only still images are cropped. */
export function canCropImage(mime: string): boolean {
  return mime === "image/png" || mime === "image/jpeg" || mime === "image/webp";
}

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** File name that matches the encoded type (the canvas may fall back to PNG). */
export function croppedFileName(name: string, mime: string): string {
  const extension = EXTENSIONS[mime];
  if (!extension) return name;
  const base = name.replace(/\.[^./]+$/, "") || "imagem";
  return `${base}.${extension}`;
}

/**
 * Which result to upload. The picker validated the original, not the crop, so
 * the crop may only replace it when it is not bigger; otherwise retry as JPEG,
 * and if that is still bigger, keep the original.
 */
export function pickCropResult(
  originalSize: number,
  encoded: { size: number; type: string },
  alreadyJpeg: boolean
): "use" | "retry-jpeg" | "keep-original" {
  if (encoded.size <= originalSize) return "use";
  return alreadyJpeg ? "keep-original" : "retry-jpeg";
}
