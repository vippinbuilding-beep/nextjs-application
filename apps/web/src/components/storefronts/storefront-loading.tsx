"use client";

import { useParams } from "next/navigation";

import { PageSkeleton } from "@/components/ui/page-skeleton";

import { STOREFRONT_THEME_BY_SLUG } from ".";
import { kelinTokensClassName } from "./kelin-vaz/kelin-vaz-footer";
import { KelinVazSkeleton } from "./kelin-vaz/kelin-vaz-skeleton";

/**
 * `loading.tsx` de /@slug e /@slug/produto: vitrine com tema próprio ganha o
 * esqueleto nas cores dela; o resto continua com o padrão.
 */
export function StorefrontLoading({ variant }: { variant: "profile" | "product" }) {
  const params = useParams<{ creator?: string }>();
  const slug = decodeURIComponent(params.creator ?? "").replace(/^@/, "");
  const theme = STOREFRONT_THEME_BY_SLUG[slug];

  if (theme === "kelin-vaz") {
    // O perfil é a tela padrão com as cores dela; o livro tem página própria.
    if (variant === "product") return <KelinVazSkeleton />;
    return (
      <div className={kelinTokensClassName}>
        <PageSkeleton variant="storefront" />
      </div>
    );
  }
  return <PageSkeleton variant={variant === "profile" ? "storefront" : "product"} />;
}
