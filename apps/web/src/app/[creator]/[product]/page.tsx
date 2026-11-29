import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PublicNavBar } from "@/components/navigation/public-nav-bar";
import { ProductLanding } from "@/components/products/product-landing";
import { isStorefrontTheme } from "@/components/storefronts";
import { KelinVazProduct } from "@/components/storefronts/kelin-vaz/kelin-vaz-product";
import { KELIN_COVER_SRC } from "@/components/storefronts/kelin-vaz/kelin-vaz-profile";
import { VisitTracker } from "@/components/visits/visit-tracker";
import { JsonLd } from "@/components/seo/json-ld";
import { productJsonLd } from "@/lib/structured-data";
import { toAbsoluteUrl } from "@/lib/metadata";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { PageShell } from "@vippin/ui/page-shell";
import type { ProductType } from "@vippin/core/models/product";
import { productAspectRatio } from "@/lib/media-dimensions";
import { createProductMetadata } from "@/lib/metadata";
import {
  getCreatorProduct,
  getPublicProfile,
  getRequestSupabase,
  getRequestUser,
  parseCreatorSlug,
} from "@/lib/public-page-data";
import { loadPhysicalSaleInfo } from "@/lib/shipping/physical-sale-info";
import { getProductThumbnailUrl } from "@/lib/supabase/storage";

interface ProductPageProps {
  params: Promise<{ creator: string; product: string }>;
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { creator, product } = await params;
  const profile = await getPublicProfile(parseCreatorSlug(creator));

  if (!profile) {
    return { title: "Produto não encontrado" };
  }

  const row = await getCreatorProduct(profile.id, decodeURIComponent(product));

  if (!row) {
    return { title: "Produto não encontrado" };
  }

  return createProductMetadata({
    title: row.title,
    description: row.description,
    priceCents: row.price_cents ?? 0,
    creatorHandle: profile.creator_name ?? profile.slug,
    creatorSlug: profile.slug,
    productSlug: row.slug,
    productId: row.id,
    thumbnailPath: row.thumbnail_path,
    type: row.type as ProductType,
  });
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { creator, product } = await params;
  const productSlug = decodeURIComponent(product);

  // Perfil e usuário em paralelo; o perfil vem do cache do generateMetadata.
  const [supabase, profile, user] = await Promise.all([
    getRequestSupabase(),
    getPublicProfile(parseCreatorSlug(creator)),
    getRequestUser(),
  ]);

  if (!profile) notFound();

  const row = await getCreatorProduct(profile.id, productSlug);

  if (!row) notFound();

  const isOwner = user?.id === profile.id;

  // Only physical products exist; legacy digital rows (cancelled) are gone.
  if (row.type !== "physical") notFound();

  const type = row.type as ProductType;

  // Seller identification (Decreto 7.962/2013, masked document via RPC) and
  // whether the creator can receive a new order right now.
  const { seller, available } = await loadPhysicalSaleInfo(supabase, row.id, profile.id);

  const thumbnailUrl = row.thumbnail_path
    ? getProductThumbnailUrl(row.id, row.thumbnail_path)
    : null;
  const bannerAspectRatio = productAspectRatio({
    thumbnailWidth: row.thumbnail_width,
    thumbnailHeight: row.thumbnail_height,
  });

  if (isStorefrontTheme(profile.storefront_theme)) {
    return (
      <>
        <VisitTracker scope="product" targetId={row.id} disabled={isOwner} />
        <JsonLd
          data={productJsonLd({
            name: row.title,
            description: row.description,
            priceCents: row.price_cents ?? 0,
            imageUrl: toAbsoluteUrl(KELIN_COVER_SRC),
            creatorName: profile.creator_name ?? profile.slug,
            creatorSlug: profile.slug,
            productSlug: row.slug,
            inStock: (row.stock ?? 0) > 0 && available,
          })}
        />
        <KelinVazProduct
          productId={row.id}
          title={row.title}
          description={row.description}
          priceCents={row.price_cents ?? 0}
          weightGrams={row.weight_grams ?? null}
          shippingMode={row.shipping_mode === "free" ? "free" : "buyer_pays"}
          inStock={(row.stock ?? 0) > 0}
          available={available}
          seller={seller}
          creatorSlug={profile.slug}
          creatorHandle={profile.creator_name ?? profile.slug}
          isAuthenticated={Boolean(user)}
          isOwner={isOwner}
        />
      </>
    );
  }

  // Everyone (owner included) sees the sales page; buyers track their orders
  // in "Meus pedidos".
  return (
    <LayoutBackground element="main" className="flex min-h-svh flex-col">
      <PublicNavBar backFallback={`/@${profile.slug}`} sticky={false} />
      <VisitTracker scope="product" targetId={row.id} disabled={isOwner} />
      <JsonLd
        data={productJsonLd({
          name: row.title,
          description: row.description,
          priceCents: row.price_cents ?? 0,
          imageUrl: row.thumbnail_path ? toAbsoluteUrl(`/api/products/${row.id}/thumbnail`) : null,
          creatorName: profile.creator_name ?? profile.slug,
          creatorSlug: profile.slug,
          productSlug: row.slug,
          inStock: (row.stock ?? 0) > 0 && available,
        })}
      />
      <PageShell className="pt-6 sm:pt-8">
        <ProductLanding
          productId={row.id}
          type={type}
          title={row.title}
          description={row.description}
          priceCents={row.price_cents ?? 0}
          thumbnailUrl={thumbnailUrl}
          bannerAspectRatio={bannerAspectRatio}
          productSlug={row.slug}
          creatorId={profile.id}
          creatorSlug={profile.slug}
          creatorHandle={profile.creator_name ?? profile.slug}
          creatorAvatarPath={profile.avatar_path}
          creatorAvatarUrl={profile.avatar_url}
          isOwner={isOwner}
          physical={{
            shippingMode: row.shipping_mode === "free" ? "free" : "buyer_pays",
            inStock: (row.stock ?? 0) > 0,
            available,
            seller,
          }}
        />
      </PageShell>
    </LayoutBackground>
  );
}
