import Link from "next/link";
import { Package } from "lucide-react";

import type { ProductWithCreator } from "@vippin/core/repositories/product-repository";
import { formatBRL } from "@vippin/core/domain/money";
import { productAspectRatio } from "@/lib/media-dimensions";
import { PRODUCT_TYPES } from "@/lib/products";
import { getProductThumbnailUrl } from "@/lib/supabase/storage";
import { cn } from "@vippin/ui/lib/utils";

import { ProductThumbnail } from "./product-thumbnail";

interface ProductFeedProps {
  products: ProductWithCreator[];
  emptyLabel?: string;
  /** Highlights price on cards (explore feed). */
  emphasizePrice?: boolean;
  /** Uses a wider multi-column grid (explore full-screen layout). */
  wideGrid?: boolean;
}

/**
 * Lists products from multiple creators (explore feed).
 */
export function ProductFeed({
  products,
  emptyLabel = "Nenhum produto encontrado.",
  emphasizePrice = false,
  wideGrid = false,
}: ProductFeedProps) {
  if (!products.length) {
    return (
      <div className="flex flex-col items-center gap-2 py-6 text-center">
        <span className="flex size-12 items-center justify-center rounded-xl border border-border bg-muted">
          <Package className="size-6" />
        </span>
        <p className="text-muted-foreground text-sm">{emptyLabel}</p>
      </div>
    );
  }

  return (
    <ul
      className={cn(
        "grid grid-cols-1 gap-4",
        wideGrid ? "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" : "sm:grid-cols-2"
      )}
    >
      {products.map((item) => (
        <li key={item.id}>
          <ProductFeedCard item={item} emphasizePrice={emphasizePrice} />
        </li>
      ))}
    </ul>
  );
}

function ProductPriceBadge({
  cents,
  size = "md",
  className,
}: {
  cents: number;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const isFree = cents <= 0;

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-lg border border-border font-semibold",
        size === "lg" && "px-3 py-1.5 text-base",
        size === "md" && "px-2.5 py-1 text-sm",
        size === "sm" && "px-2 py-0.5 text-xs",
        isFree
          ? "bg-muted text-foreground"
          : "bg-secondary text-secondary-foreground",
        className
      )}
    >
      {isFree ? "Grátis" : formatBRL(cents)}
    </span>
  );
}

function ProductFeedCard({
  item,
  emphasizePrice,
}: {
  item: ProductWithCreator;
  emphasizePrice: boolean;
}) {
  const thumbnailUrl = item.thumbnailPath
    ? getProductThumbnailUrl(item.id, item.thumbnailPath)
    : null;
  const href = `/@${item.creator.slug}/${item.slug}`;

  const bannerAspectRatio = productAspectRatio({
    thumbnailWidth: item.thumbnailWidth,
    thumbnailHeight: item.thumbnailHeight,
  });

  return (
    <Link
      href={href}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-background transition-[color,background-color,border-color,opacity,transform] hover:-translate-y-1"
    >
      <span className="relative block">
        <ProductThumbnail
          type={item.type}
          thumbnailUrl={thumbnailUrl}
          className="w-full rounded-none border-0 border-b"
          iconClassName="size-10"
          sizes="(min-width: 640px) 45vw, 100vw"
          aspectRatio={bannerAspectRatio}
        />
        {emphasizePrice && (
          <ProductPriceBadge
            cents={item.priceCents}
            size="lg"
            className="absolute top-3 right-3"
          />
        )}
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-2 p-4">
        <span className="line-clamp-2 text-base leading-snug font-semibold">
          {item.title}
        </span>

        <span className="text-muted-foreground truncate text-xs font-medium">
          {item.creator.handle}
        </span>

        {item.description ? (
          <span className="text-muted-foreground line-clamp-2 text-xs font-medium">
            {item.description}
          </span>
        ) : (
          <span className="text-muted-foreground text-xs font-medium">
            {PRODUCT_TYPES[item.type].shortLabel}
          </span>
        )}

        {!emphasizePrice && (
          <span className="flex justify-end">
            <ProductPriceBadge cents={item.priceCents} size="sm" />
          </span>
        )}
      </span>
    </Link>
  );
}
