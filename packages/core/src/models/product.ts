/**
 * Domain model for a product.
 *
 * This type is backend-agnostic: it must never import or reference Supabase
 * (or any other infrastructure) types. Infrastructure adapters are responsible
 * for mapping their own shapes to/from this model.
 */

// A physical item shipped by the creator (via Melhor Envio). Digital products
// (single lessons and documents) were removed; old rows stay cancelled.
export type ProductType = "physical";

export type ProductStatus = "active" | "cancelled";

/**
 * Who pays the freight of a physical product:
 * - `buyer_pays`: quoted at checkout and added to the PIX;
 * - `free`: free for the buyer — the cost comes out of the creator's share.
 */
export type ShippingMode = "buyer_pays" | "free";

export interface Product {
  id: string;
  creatorId: string;
  type: ProductType;
  title: string;
  description?: string;
  status: ProductStatus;
  // Price is always stored in cents to avoid floating-point issues.
  priceCents: number;
  // Unique (per creator) public handle used to build the product link:
  // /@<creator slug>/<slug>.
  slug: string;
  // Optional thumbnail image shown instead of the generic type icon.
  thumbnailPath?: string;
  thumbnailMime?: string;
  thumbnailWidth?: number;
  thumbnailHeight?: number;
  // Packed weight/dimensions, stock and freight payer.
  weightGrams?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  stock?: number;
  shippingMode?: ShippingMode;
  createdAt: Date;
  updatedAt: Date;
}
