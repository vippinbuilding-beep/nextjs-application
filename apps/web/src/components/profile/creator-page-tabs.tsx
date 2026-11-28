"use client";

import { Link2, Package } from "lucide-react";

import ProductCard from "@/components/products/product-card";
import { RevealGroup } from "@vippin/ui/reveal-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@vippin/ui/tabs";
import type { ProfileLink } from "@vippin/core/models/profile-link";
import type { ProductType } from "@vippin/core/models/product";
import {
  getAvailableCreatorTabs,
  resolveCreatorDefaultTab,
  type CreatorProfileTab,
} from "@/lib/creator-profile-tabs";

import { CreatorLinkCard } from "./creator-links-list";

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
}

interface CreatorPageTabsProps {
  products: ProductListItem[];
  links: ProfileLink[];
  profile: {
    slug: string;
    id: string;
  };
  mode?: "public" | "manage";
  defaultTab?: CreatorProfileTab | null;
}

/**
 * Creator profile: products and links. With both, two tabs ("Produtos" and
 * "Links"); with only one kind, a single list.
 */
export function CreatorPageTabs({
  products,
  links,
  profile,
  mode = "public",
  defaultTab,
}: CreatorPageTabsProps) {
  const hasLinks = links.length > 0;
  const hasProducts = products.length > 0;

  if (!hasLinks && !hasProducts) {
    return (
      <div className="flex flex-col items-start gap-3 py-10">
        <Package className="text-muted-foreground size-6" />
        <p className="text-muted-foreground">Nenhum conteúdo publicado ainda.</p>
      </div>
    );
  }

  if (!hasLinks || !hasProducts) {
    return <CreatorFeed links={links} products={products} profile={profile} mode={mode} />;
  }

  const tabs = getAvailableCreatorTabs({ hasLinks, hasProducts });
  const defaultValue = resolveCreatorDefaultTab(defaultTab, tabs);

  if (!defaultValue) {
    return null;
  }

  return (
    <Tabs defaultValue={defaultValue} className="gap-10">
      <TabsList variant="underline">
        <TabsTrigger value="products">
          <Package className="size-4" />
          Produtos
        </TabsTrigger>
        <TabsTrigger value="links">
          <Link2 className="size-4" />
          Links
        </TabsTrigger>
      </TabsList>

      <TabsContent value="products">
        <CreatorFeed
          links={[]}
          products={products}
          profile={profile}
          mode={mode}
          emptyLabel="Nenhum produto publicado ainda."
        />
      </TabsContent>
      <TabsContent value="links">
        <CreatorFeed
          links={links}
          products={[]}
          profile={profile}
          mode={mode}
          emptyLabel="Nenhum link publicado ainda."
        />
      </TabsContent>
    </Tabs>
  );
}

function CreatorFeed({
  links,
  products,
  profile,
  mode,
  emptyLabel = "Nenhum conteúdo nesta categoria.",
}: {
  links: ProfileLink[];
  products: ProductListItem[];
  profile: CreatorPageTabsProps["profile"];
  mode: "public" | "manage";
  emptyLabel?: string;
}) {
  if (links.length === 0 && products.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 py-10">
        <Package className="text-muted-foreground size-6" />
        <p className="text-muted-foreground">{emptyLabel}</p>
      </div>
    );
  }

  // Grade de produtos: capa grande, título e preço embaixo.
  const productListClassName = "grid grid-cols-1 gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <div className="flex flex-col gap-12">
      {links.length > 0 && (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {links.map((link) => (
            <li key={`link-${link.id}`}>
              <CreatorLinkCard link={link} />
            </li>
          ))}
        </ul>
      )}

      {products.length > 0 && (
        // Cards abaixo da dobra entram em cascata ao rolar; os da primeira
        // tela aparecem prontos (LCP).
        <RevealGroup as="ul" className={productListClassName}>
          {products.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              profile={profile}
              type={product.type}
              mode={mode}
            />
          ))}
        </RevealGroup>
      )}
    </div>
  );
}
