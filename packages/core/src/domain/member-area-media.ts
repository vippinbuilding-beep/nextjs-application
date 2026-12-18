export const MEMBER_AREA_MEDIA_LIMITS = {
  maxItems: 10,
  imageMaxBytes: 10 * 1024 * 1024,
  videoMaxBytes: 200 * 1024 * 1024,
  imageMimes: ["image/jpeg", "image/png", "image/webp"],
  videoMimes: ["video/mp4"],
  altMax: 140,
} as const;

export function validateMediaUpload(kind: unknown, mime: unknown, sizeBytes: unknown, currentCount: number): string | null {
  const limits = MEMBER_AREA_MEDIA_LIMITS;
  if (currentCount >= limits.maxItems) return "A galeria aceita até 10 itens.";
  if (kind !== "image" && kind !== "video") return "Escolha uma imagem ou um vídeo.";
  const allowed: readonly string[] = kind === "image" ? limits.imageMimes : limits.videoMimes;
  if (typeof mime !== "string" || !allowed.includes(mime)) return "Formato de arquivo inválido.";
  if (typeof sizeBytes !== "number" || !Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
    return "Tamanho de arquivo inválido.";
  }
  if (kind === "image" && sizeBytes > limits.imageMaxBytes) return "A imagem deve ter até 10 MB.";
  if (kind === "video" && sizeBytes > limits.videoMaxBytes) return "O vídeo deve ter até 200 MB.";
  return null;
}

const UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

export function isExpiredMediaUpload(
  item: { status: "ready" | "uploading"; createdAt: Date },
  now = Date.now()
): boolean {
  return item.status === "uploading" && now - item.createdAt.getTime() >= UPLOAD_TTL_MS;
}
