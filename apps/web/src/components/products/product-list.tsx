import { Package } from "lucide-react";

import type { ProductType } from "@vippin/core/models/product";
import ProductCard from "./product-card";

interface ProductListItem {
  id: string;
  title: string;
  description?: string;
  thumbnailPath?: string;
  thumbnailWidth?: number | null;
  thumbnailHeight?: number | null;
  slug: string;
  type: ProductType;
  priceCents?: number | null;
  stock?: number;
  status?: "active" | "cancelled";
}

interface ProductListProps {
  products: ProductListItem[];
  profile: { slug: string; id: string };
  /** `manage` links to the edit page and shows stock/status badges. */
  mode?: "public" | "manage";
  emptyLabel?: string;
}

/**
 * Grade de produtos do criador. No painel (`manage`), os que estão no ar vêm
 * primeiro e os cancelados ficam numa seção à parte, embaixo.
 */
export function ProductList({
  products,
  profile,
  mode = "public",
  emptyLabel = "Nenhum produto publicado ainda.",
}: ProductListProps) {
  if (products.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
        <span className="bg-muted flex size-12 items-center justify-center rounded-xl">
          <Package className="size-6" />
        </span>
        <p className="text-muted-foreground text-sm">{emptyLabel}</p>
      </div>
    );
  }

  const active = products.filter((product) => product.status !== "cancelled");
  const cancelled = products.filter((product) => product.status === "cancelled");

  return (
    <div className="flex flex-col gap-12">
      {active.length > 0 && <Grid products={active} profile={profile} mode={mode} />}
      {cancelled.length > 0 && (
        <section className="flex flex-col gap-4">
          <h3 className="text-muted-foreground text-sm font-semibold">Fora do ar</h3>
          <Grid products={cancelled} profile={profile} mode={mode} />
        </section>
      )}
    </div>
  );
}

function Grid({
  products,
  profile,
  mode,
}: Required<Pick<ProductListProps, "profile" | "mode">> & { products: ProductListItem[] }) {
  return (
    <ul className="grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      {products.map((product) => (
        <li key={product.id}>
          <ProductCard
            product={product}
            profile={profile}
            type={product.type}
            mode={mode}
            status={product.status}
          />
        </li>
      ))}
    </ul>
  );
}
