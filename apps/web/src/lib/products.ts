import type { ProductType } from "@vippin/core/models/product";

export interface ProductTypeConfig {
  label: string;
  shortLabel: string;
  description: string;
}

const MB = 1024 * 1024;

/**
 * Product field limits. These mirror the CHECK constraints on
 * `public.products` (see `supabase/migrations/20260708_product_limits.sql`,
 * `20260716_product_price_minimum.sql` and `20260816_product_description_5000.sql`):
 * the client validation here is just UX, the database is the real guard.
 */
export const PRODUCT_LIMITS = {
  titleMin: 2,
  titleMax: 80,
  descriptionMax: 5000,
  // Price range: see PHYSICAL_PRODUCT_LIMITS (@vippin/core/domain/shipping).
} as const;

export const PRODUCT_TYPES: Record<ProductType, ProductTypeConfig> = {
  physical: {
    label: "Produto físico",
    shortLabel: "Produto",
    description:
      "Um item que você envia pelos Correios ou transportadora. A etiqueta sai pela Vippin.",
  },
};

/** Thumbnail images accept common web formats and are capped at 50 MB. */
export const THUMBNAIL_MAX_SIZE = 50 * MB;
export const THUMBNAIL_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

export function isProductType(value: string): value is ProductType {
  return value === "physical";
}

export function getProductTypeConfig(type: ProductType): ProductTypeConfig {
  return PRODUCT_TYPES[type];
}

/** Returns an error message if the thumbnail image is invalid, else null. */
export function validateThumbnailFile(file: File): string | null {
  if (!file.type.startsWith("image/")) {
    return "A miniatura precisa ser uma imagem (PNG, JPG, WEBP ou GIF).";
  }
  if (file.size > THUMBNAIL_MAX_SIZE) {
    return `A imagem é muito grande. Tamanho máximo: ${formatFileSize(
      THUMBNAIL_MAX_SIZE
    )}.`;
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024))
  );
  const value = bytes / Math.pow(1024, i);
  return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
