const DEFAULT_ASPECT_RATIO = 16 / 9;

export function readImageDimensions(
  file: File
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Não foi possível ler as dimensões da imagem."));
    };
    img.src = url;
  });
}

export function productAspectRatio(opts: {
  thumbnailWidth?: number | null;
  thumbnailHeight?: number | null;
}): number {
  const { thumbnailWidth, thumbnailHeight } = opts;

  if (thumbnailWidth && thumbnailHeight && thumbnailWidth > 0 && thumbnailHeight > 0) {
    return thumbnailWidth / thumbnailHeight;
  }

  return DEFAULT_ASPECT_RATIO;
}
