"use client";

import { ExternalLink, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { BackButton } from "@/components/navigation/back-button";
import { CreatorPayoutPreview } from "@/components/creator/creator-payout-preview";
import { PublishChecklist } from "@/components/products/publish-checklist";
import { useAuth } from "@/components/providers/auth-provider";
import { fetchShipFromStatus } from "@/components/shipping/ship-from-form";
import {
  PhysicalProductFields,
  parsePhysicalFields,
  physicalFieldsFromProduct,
  validatePhysicalFields,
  type PhysicalFieldsValue,
} from "@/components/shipping/physical-product-fields";
import { ImageUploadField } from "@/components/ui/file-upload-field";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@vippin/ui/dialog";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { FormSection } from "@vippin/ui/page-shell";
import { PriceInput } from "@vippin/ui/price-input";
import { Textarea } from "@vippin/ui/textarea";
import type { Product, ProductType } from "@vippin/core/models/product";
import { formatBRL } from "@vippin/core/domain/money";
import { PHYSICAL_PRODUCT_LIMITS } from "@vippin/core/domain/shipping";
import { creatorProductFeeDescription } from "@/lib/payments/platform-fee";
import {
  formatFileSize,
  PRODUCT_LIMITS,
  THUMBNAIL_ACCEPT,
  THUMBNAIL_MAX_SIZE,
  validateThumbnailFile,
} from "@/lib/products";
import { readImageDimensions } from "@/lib/media-dimensions";
import { hasPayoutDetails } from "@/lib/profile/payout-details";
import { toast } from "@/lib/toast";
import { navigateBack } from "@/lib/navigation/navigate-back";
import { productRepository } from "@vippin/supabase/factories/repository-factory";
import { useImageCrop, type ImageCropOptions } from "@/components/ui/image-crop-dialog";

/** Product photo: square, portrait or wide, as the seller prefers. */
const PRODUCT_CROP: ImageCropOptions = {
  aspects: [
    { label: "Quadrado", value: 1 },
    { label: "Retrato 4:5", value: 4 / 5 },
    { label: "Paisagem 16:9", value: 16 / 9 },
  ],
};

interface ProductFormProps {
  type: ProductType;
  /** Present when editing an existing product. */
  product?: Product;
}

const { titleMin: TITLE_MIN, titleMax: TITLE_MAX, descriptionMax: DESCRIPTION_MAX } =
  PRODUCT_LIMITS;
const { priceMinCents: PRICE_MIN_CENTS, priceMaxCents: PRICE_MAX_CENTS } =
  PHYSICAL_PRODUCT_LIMITS;

/** What a creator still needs before publishing (null while loading). */
interface PublishReadiness {
  payout: boolean | null;
  shipFrom: boolean | null;
}

/**
 * Create/edit form of a (physical) product: cover, name and description, price,
 * delivery and, when creating, "Antes de publicar" with what the creator still
 * needs to sell (payout details, sender address, seller terms).
 */
export function ProductForm({ type, product }: ProductFormProps) {
  const { withCrop, cropDialog } = useImageCrop();
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const isEdit = Boolean(product);

  const [title, setTitle] = useState(product?.title ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [priceCents, setPriceCents] = useState(product?.priceCents ?? 0);
  const [sellerTermsAccepted, setSellerTermsAccepted] = useState<boolean | null>(null);
  const [physical, setPhysical] = useState<PhysicalFieldsValue>(() =>
    physicalFieldsFromProduct(product)
  );
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const isCancelled = product?.status === "cancelled";
  const [shipFromReady, setShipFromReady] = useState<boolean | null>(null);
  const checklistRef = useRef<HTMLDivElement>(null);

  // Requirements can be completed in another tab (links open in a new one):
  // check again whenever this tab regains focus.
  const loadReadiness = useCallback(() => {
    fetchShipFromStatus()
      .then((status) => setShipFromReady(Boolean(status.shipFrom)))
      .catch(() => setShipFromReady(false));
  }, []);

  useEffect(() => {
    loadReadiness();
    function onVisible() {
      if (document.visibilityState !== "visible") return;
      loadReadiness();
      void refreshUser();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [loadReadiness, refreshUser]);

  const readiness: PublishReadiness = {
    payout: user ? hasPayoutDetails(user) : null,
    shipFrom: shipFromReady,
  };

  function handleThumbnailChange(selected: File | null) {
    if (selected) setError(null);
    setThumbnailFile(selected);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitProduct();
  }

  function blockPublish(message: string) {
    setError(message);
    checklistRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function submitProduct() {
    if (!user) return;

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < TITLE_MIN || trimmedTitle.length > TITLE_MAX) {
      setError(
        `O nome precisa ter entre ${TITLE_MIN} e ${TITLE_MAX} caracteres.`
      );
      return;
    }

    const trimmedDescription = description.trim();
    if (trimmedDescription.length > DESCRIPTION_MAX) {
      setError(
        `A descrição pode ter no máximo ${DESCRIPTION_MAX} caracteres.`
      );
      return;
    }

    if (priceCents > PRICE_MAX_CENTS) {
      setError(`O preço máximo é ${formatBRL(PRICE_MAX_CENTS)}.`);
      return;
    }

    if (priceCents < PRICE_MIN_CENTS) {
      setError(`Produtos custam a partir de ${formatBRL(PRICE_MIN_CENTS)}.`);
      return;
    }

    const physicalError = validatePhysicalFields(physical);
    if (physicalError) {
      setError(physicalError);
      return;
    }

    if (!user.slug) {
      setError("Seu perfil ainda não tem um link. Conclua o onboarding.");
      return;
    }

    if (!isEdit) {
      if (readiness.payout !== true) {
        blockPublish("Complete seus dados para receber antes de publicar.");
        return;
      }
      if (readiness.shipFrom !== true) {
        blockPublish("Cadastre seu endereço de remetente antes de publicar.");
        return;
      }
      if (sellerTermsAccepted !== true) {
        blockPublish("Aceite os Termos do vendedor antes de publicar.");
        return;
      }
    }

    setError(null);
    setSubmitting(true);

    try {
      const description_ = trimmedDescription || undefined;
      const physicalData = parsePhysicalFields(physical);

      if (isEdit && product) {
        await productRepository.update(product.id, {
          title: trimmedTitle,
          description: description_,
          priceCents,
          ...physicalData,
        });
        if (thumbnailFile) {
          const uploadedThumbnail = await productRepository.uploadThumbnail(
            product.id,
            thumbnailFile
          );
          const thumbnailDimensions = await readImageDimensions(
            thumbnailFile
          ).catch(() => null);
          await productRepository.update(product.id, {
            thumbnailPath: uploadedThumbnail.thumbnailPath,
            thumbnailMime: uploadedThumbnail.thumbnailMime,
            ...(thumbnailDimensions
              ? {
                thumbnailWidth: thumbnailDimensions.width,
                thumbnailHeight: thumbnailDimensions.height,
              }
              : {}),
          });
        }
        toast.saved();
        navigateBack(router, "/painel/produtos");
        return;
      }

      const slug = await productRepository.generateUniqueSlug(trimmedTitle);
      const created = await productRepository.create(user.id, {
        type,
        title: trimmedTitle,
        description: description_,
        priceCents,
        slug,
        ...physicalData,
      });

      if (thumbnailFile) {
        const uploadedThumbnail = await productRepository.uploadThumbnail(
          created.id,
          thumbnailFile
        );
        const thumbnailDimensions = await readImageDimensions(thumbnailFile).catch(
          () => null
        );
        await productRepository.update(created.id, {
          thumbnailPath: uploadedThumbnail.thumbnailPath,
          thumbnailMime: uploadedThumbnail.thumbnailMime,
          ...(thumbnailDimensions
            ? {
              thumbnailWidth: thumbnailDimensions.width,
              thumbnailHeight: thumbnailDimensions.height,
            }
            : {}),
        });
      }

      toast.published();
      router.push("/painel/produtos");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erro ao salvar o produto.";
      setError(message);
      toast.error(message);
      setSubmitting(false);
    }
  }

  async function handleCancelProduct() {
    if (!product) return;

    setError(null);
    setDeleting(true);

    try {
      await productRepository.cancel(product.id);
      setShowDeleteConfirm(false);
      toast.cancelled();
      router.replace("/painel/produtos");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erro ao cancelar o produto.";
      setError(message);
      toast.error(message);
      setDeleting(false);
    }
  }

  async function handleRestoreProduct() {
    if (!product) return;

    setError(null);
    setRestoring(true);

    try {
      await productRepository.restore(product.id);
      toast.restored();
      router.replace("/painel/produtos");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erro ao restaurar o produto.";
      setError(message);
      toast.error(message);
      setRestoring(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-col gap-8">
      {isEdit && product && user?.slug && (
        <div className="flex justify-end">
          <Button type="button" variant="outline" size="sm" asChild>
            <Link href={`/@${user.slug}/${product.slug}`}>
              <ExternalLink className="size-4" />
              Ver página
            </Link>
          </Button>
        </div>
      )}

      <Card className="px-6 py-6 sm:px-10 sm:py-8">
        <FormSection title="Foto" description="A primeira coisa que o comprador vê na vitrine e no link.">
          <div className="flex flex-col gap-2">
            <Label htmlFor="thumbnail">Foto do produto (opcional)</Label>
            {cropDialog}
            <ImageUploadField
              id="thumbnail"
              accept={THUMBNAIL_ACCEPT}
              file={thumbnailFile}
              onFileChange={withCrop(PRODUCT_CROP, handleThumbnailChange)}
              validate={validateThumbnailFile}
              onValidationError={setError}
              existingFileName={
                isEdit && product?.thumbnailPath && !thumbnailFile ? "Foto atual" : null
              }
              hint={`PNG, JPG, WEBP ou GIF até ${formatFileSize(THUMBNAIL_MAX_SIZE)}. Fundo limpo e boa luz vendem mais.`}
            />
          </div>
        </FormSection>

        <FormSection title="Nome e descrição" description="O que é o produto e o que vem no pacote.">
          <div className="flex flex-col gap-2">
            <Label htmlFor="title">Nome do produto</Label>
            <Input
              id="title"
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, TITLE_MAX))}
              minLength={TITLE_MIN}
              maxLength={TITLE_MAX}
              placeholder="Ex.: Camiseta oficial do canal"
              required
            />
            <p className="text-muted-foreground text-right text-xs">
              {title.length}/{TITLE_MAX}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="description">Descrição (opcional)</Label>
            <Textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value.slice(0, DESCRIPTION_MAX))}
              className="min-h-48"
              maxLength={DESCRIPTION_MAX}
              placeholder="Tamanho, material, cor, o que vem junto e o prazo para postar."
            />
            <p className="text-muted-foreground text-right text-xs">
              {description.length}/{DESCRIPTION_MAX}
            </p>
          </div>
        </FormSection>

        <FormSection title="Preço" description="Quanto o comprador paga e quanto chega para você.">
          <div className="flex flex-col gap-2">
            <Label htmlFor="price">Preço</Label>
            <PriceInput
              id="price"
              valueCents={priceCents}
              onChangeCents={setPriceCents}
              maxCents={PRICE_MAX_CENTS}
            />
            <p className="text-muted-foreground text-xs">
              De {formatBRL(PRICE_MIN_CENTS)} a {formatBRL(PRICE_MAX_CENTS)}, sem contar o frete.{" "}
              {creatorProductFeeDescription()}
            </p>
            {physical.shippingMode === "buyer_pays" && (
              <CreatorPayoutPreview grossCents={priceCents} />
            )}
          </div>
        </FormSection>

        <FormSection title="Entrega" description="Embalagem, estoque e quem paga o frete.">
          <PhysicalProductFields
            value={physical}
            onChange={setPhysical}
            priceCents={priceCents}
            disabled={submitting}
            hasShipFrom={shipFromReady === true}
          />
        </FormSection>

        {!isEdit && (
          <FormSection
            title="Antes de publicar"
            description="O que a Vippin precisa para você vender. Só uma vez."
          >
            <div ref={checklistRef} className="scroll-mt-24">
              <PublishChecklist
                payoutReady={readiness.payout}
                shipFromReady={readiness.shipFrom}
                onTermsAcceptedChange={setSellerTermsAccepted}
                disabled={submitting}
              />
            </div>
          </FormSection>
        )}
      </Card>

      {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}

          {isEdit && product && isCancelled && (
            <div className="rounded-3xl border border-dashed border-input p-6">
              <p className="text-sm font-semibold">Produto cancelado</p>
              <p className="text-muted-foreground mt-1 text-xs">
                Este produto está fora do ar para novos compradores. Restaure
                para publicá-lo de novo.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-3 w-full sm:w-auto"
                onClick={() => void handleRestoreProduct()}
                disabled={submitting || restoring}
              >
                <RotateCcw className="size-4" />
                {restoring ? "Restaurando..." : "Restaurar produto"}
              </Button>
            </div>
          )}

          {isEdit && product && !isCancelled && (
            <div className="rounded-3xl border border-destructive/30 p-6">
              <p className="text-sm font-semibold text-destructive">Zona de perigo</p>
              <p className="text-muted-foreground mt-1 text-xs">
                Cancelar tira o produto do ar: ele deixa de aparecer para novos
                compradores. Pedidos já feitos continuam normalmente.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-3 w-full border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive sm:w-auto"
                onClick={() => setShowDeleteConfirm(true)}
                disabled={submitting || deleting}
              >
                <Trash2 className="size-4" />
                Cancelar produto
              </Button>
            </div>
          )}

      <div className="flex justify-end gap-3">
        <BackButton fallback="/" disabled={submitting || deleting} />
        <Button type="submit" size="lg" disabled={submitting || deleting}>
          {submitting
            ? "Salvando..."
            : isEdit
              ? "Salvar alterações"
              : "Publicar produto"}
        </Button>
      </div>

      <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancelar produto?</DialogTitle>
            <DialogDescription>
              {product?.title
                ? `"${product.title}" sairá do ar para novos compradores. Pedidos já feitos continuam normalmente.`
                : "Este produto sairá do ar para novos compradores."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowDeleteConfirm(false)}
              disabled={deleting}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleCancelProduct()}
              disabled={deleting}
            >
              {deleting ? "Cancelando..." : "Cancelar produto"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
