"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { CreatorModuleHeader } from "@/components/creator/creator-module-header";
import { ProductList } from "@/components/products/product-list";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@vippin/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@vippin/ui/card";
import { Loading } from "@vippin/ui/loading";
import { ScreenLoading } from "@vippin/ui/screen-loading";
import type { Product } from "@vippin/core/models/product";
import { isCreator } from "@/lib/user-role";
import { productRepository } from "@vippin/supabase/factories/repository-factory";

export function CreatorProductsPanel() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);

  const loadProducts = useCallback(async (creatorId: string) => {
    setProductsLoading(true);
    try {
      const list = await productRepository.listByCreator(creatorId);
      setProducts(list);
    } catch {
      setProducts([]);
    } finally {
      setProductsLoading(false);
    }
  }, []);

  // Carrega uma vez ao entrar na tela. Depende só do id (e do papel), não do
  // objeto `user`: o Supabase reemite o usuário a cada refresh de token e a
  // cada volta de foco da aba, e isso refazia a consulta sem parar. Depois de
  // criar/editar, o formulário volta para /painel/produtos e a tela monta de novo.
  const userId = user?.id;
  const canSell = user ? isCreator(user) : false;
  useEffect(() => {
    if (!userId || !canSell) return;
    void loadProducts(userId);
  }, [userId, canSell, loadProducts]);

  if (loading || !user) {
    return <ScreenLoading />;
  }

  return (
    <div className="flex flex-col gap-6">
      <CreatorModuleHeader
        title="Produtos"
        description="Gerencie os produtos que você vende e envia."
      >
        <Button size="sm" onClick={() => router.push("/products/new")}>
          <Plus className="size-4" />
          Novo produto
        </Button>
      </CreatorModuleHeader>

      <Card>
        <CardHeader>
          <CardTitle>Seu catálogo</CardTitle>
          <CardDescription>
            Edite preço, estoque, fotos e descrição dos seus produtos.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {productsLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loading />
            </div>
          ) : (
            <ProductList
              products={products.filter((product) => product.type === "physical")}
              profile={{ id: user.id, slug: user.slug ?? "" }}
              mode="manage"
              emptyLabel="Você ainda não criou nenhum produto."
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
