import { ArrowLeft, Lock, Package, PackageX, Pencil, Undo2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { PhysicalCheckoutFlow } from "@/components/checkout/physical-checkout-flow";
import { SellerInfo, type PublicSellerInfo } from "@/components/products/seller-info";
import { formatBRL } from "@vippin/core/domain/money";
import type { ShippingMode } from "@vippin/core/models/product";
import { cn } from "@vippin/ui/lib/utils";

import { Branch, KelinMark } from "./kelin-vaz-art";
import { kelinFontVariables } from "./kelin-vaz-fonts";
import { KELIN_COVER_SRC } from "./kelin-vaz-profile";
import styles from "./kelin-vaz.module.css";

interface KelinVazProductProps {
  productId: string;
  title: string;
  description: string | null;
  priceCents: number;
  weightGrams: number | null;
  shippingMode: ShippingMode;
  inStock: boolean;
  /** Criadora pode receber pedido agora (limites PF, dados de envio). */
  available: boolean;
  seller: PublicSellerInfo | null;
  creatorSlug: string;
  creatorHandle: string;
  isAuthenticated: boolean;
  isOwner: boolean;
}

/**
 * Página do livro com o checkout na mesma tela: apresentação à esquerda e o
 * `PhysicalCheckoutFlow` real (endereço, frete e Pix, o mesmo da rota /checkout)
 * fixo à direita, com os tokens trocados para a paleta da capa.
 */
export function KelinVazProduct({
  productId,
  title,
  description,
  priceCents,
  weightGrams,
  shippingMode,
  inStock,
  available,
  seller,
  creatorSlug,
  creatorHandle,
  isAuthenticated,
  isOwner,
}: KelinVazProductProps) {
  const profileHref = `/@${creatorSlug}`;
  const [lead, ...rest] = (description ?? "").split(/\n{2,}/);

  return (
    <main className={cn(styles.root, kelinFontVariables)}>
      <header className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-4 px-5 py-6 sm:px-8 sm:py-7">
        <Link href={profileHref} className="flex items-center gap-3 text-[var(--kv-ink)]">
          <KelinMark className="size-[30px]" />
          <span className="text-xl font-extrabold tracking-[0.08em] uppercase">{creatorHandle}</span>
        </Link>
        <Link
          href={profileHref}
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold tracking-[0.1em] text-[var(--kv-ink)] hover:text-[var(--kv-red-text)]"
        >
          <ArrowLeft className="size-4" aria-hidden="true" /> VOLTAR À LOJA
        </Link>
      </header>

      <div className="mx-auto flex max-w-[1240px] flex-wrap items-start gap-12 px-5 pt-2 pb-24 sm:px-8">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-12">
          <div className="relative flex min-h-[420px] items-center justify-center overflow-hidden rounded-[4px] bg-[var(--kv-sand)] px-6 pt-14 pb-10 sm:min-h-[520px]">
            <svg
              viewBox="0 0 600 560"
              preserveAspectRatio="xMidYMid slice"
              className="absolute inset-0 size-full"
              aria-hidden="true"
            >
              <polygon points="0,560 90,420 180,560" fill="var(--kv-ink)" opacity="0.9" />
              <polygon points="440,560 530,400 620,560" fill="var(--kv-taupe)" />
              <Branch transform="translate(80 560) scale(1.4) rotate(-10)" stroke="var(--kv-stone)" strokeWidth={1.5} />
              <Branch transform="translate(520 560) scale(1.5) rotate(12)" stroke="var(--kv-red)" strokeWidth={1.5} />
            </svg>
            <Image
              src={KELIN_COVER_SRC}
              alt={`Capa do livro ${title}, de ${creatorHandle}`}
              width={1036}
              height={1518}
              priority
              sizes="(max-width: 768px) 62vw, 380px"
              className={cn(styles.cover, "relative h-auto w-[62%] max-w-[380px]")}
            />
          </div>

          <div className="flex flex-col gap-5">
            <p className="text-[13px] font-semibold tracking-[0.3em] text-[var(--kv-red-text)]">
              LIVRO FÍSICO · {creatorHandle.toUpperCase()}
            </p>
            <h1 className="text-[clamp(36px,4.4vw,60px)] leading-none font-extrabold uppercase">{title}</h1>
            <p className="text-base font-medium tracking-[0.24em] text-[var(--kv-text)]">
              EQUILÍBRIO, PROPÓSITO E LEVEZA NO CAMINHO
            </p>
            <p className="text-4xl font-extrabold">
              {formatBRL(priceCents)}{" "}
              <span className="text-[15px] font-medium text-[var(--kv-muted)]">no PIX</span>
            </p>
          </div>

          {lead && (
            <section className="flex flex-col gap-5 border-t border-[var(--kv-line)] pt-8">
              <h2 className="text-sm font-bold tracking-[0.24em]">SOBRE O LIVRO</h2>
              <p className={cn(styles.serif, "text-2xl leading-normal")}>“{lead}”</p>
              {rest.map((paragraph, i) => (
                <p key={i} className="text-[17px] leading-[1.75] whitespace-pre-line text-[var(--kv-text)]">
                  {paragraph}
                </p>
              ))}
            </section>
          )}

          <section className="flex flex-col gap-5 border-t border-[var(--kv-line)] pt-8">
            <h2 className="text-sm font-bold tracking-[0.24em]">FICHA TÉCNICA</h2>
            <dl className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-x-8 gap-y-5">
              <div className="flex flex-col gap-1">
                <dt className="text-[13px] text-[var(--kv-muted)]">Autora</dt>
                <dd className="font-semibold">{creatorHandle}</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-[13px] text-[var(--kv-muted)]">Formato</dt>
                <dd className="font-semibold">Livro físico · 21,2 × 14,1 cm</dd>
              </div>
              {weightGrams && (
                <div className="flex flex-col gap-1">
                  <dt className="text-[13px] text-[var(--kv-muted)]">Peso</dt>
                  <dd className="font-semibold">{weightGrams} g</dd>
                </div>
              )}
            </dl>
          </section>

          <section className="flex flex-wrap gap-6 rounded-[4px] bg-[var(--kv-ink)] p-7 text-[var(--kv-paper)]">
            <div className="flex flex-[1_1_220px] items-start gap-3.5">
              <Package className="size-7 shrink-0 text-[var(--kv-sun)]" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <p className="text-[15px] font-bold">Enviado pela autora</p>
                <p className="text-sm leading-normal text-[var(--kv-on-dark)]">
                  Postado pelos Correios, com código de rastreio em Meus pedidos.
                </p>
              </div>
            </div>
            <div className="flex flex-[1_1_220px] items-start gap-3.5">
              <Undo2 className="size-7 shrink-0 text-[var(--kv-sun)]" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <p className="text-[15px] font-bold">7 dias para desistir</p>
                <p className="text-sm leading-normal text-[var(--kv-on-dark)]">
                  Depois de receber, você ainda pode devolver.
                </p>
              </div>
            </div>
            <div className="flex flex-[1_1_220px] items-start gap-3.5">
              <Lock className="size-7 shrink-0 text-[var(--kv-sun)]" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <p className="text-[15px] font-bold">Compra protegida</p>
                <p className="text-sm leading-normal text-[var(--kv-on-dark)]">
                  O valor só chega à autora depois da entrega.
                </p>
              </div>
            </div>
          </section>
        </div>

        <aside
          aria-label="Checkout"
          className="flex min-w-0 flex-[1_1_380px] flex-col gap-6 rounded-[4px] border border-t-[6px] border-[var(--kv-line)] border-t-[var(--kv-red)] bg-white p-6 shadow-[0_24px_48px_-28px_rgb(60_30_20/0.35)] sm:p-7 lg:sticky lg:top-6"
        >
          <div className="flex items-center gap-3.5 rounded-[4px] bg-[var(--kv-paper)] p-3.5">
            <Image
              src={KELIN_COVER_SRC}
              alt=""
              width={56}
              height={76}
              className="h-[76px] w-14 object-cover mix-blend-multiply"
            />
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-xl font-extrabold tracking-[0.04em] uppercase">Finalizar compra</h2>
              <p className="text-[13px] text-[var(--kv-muted)]">
                {title} · {formatBRL(priceCents)}
              </p>
            </div>
          </div>

          {isOwner ? (
            <Link
              href={`/products/${productId}/edit`}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[2px] border-[1.5px] border-[var(--kv-ink)] text-sm font-bold tracking-[0.1em] text-[var(--kv-ink)] hover:bg-[var(--kv-ink)] hover:text-white"
            >
              <Pencil className="size-4" aria-hidden="true" /> EDITAR PRODUTO
            </Link>
          ) : !inStock ? (
            <Unavailable title="Esgotado" text="O livro está sem estoque no momento. Volte em breve." />
          ) : !available ? (
            <Unavailable
              title="Indisponível no momento"
              text="A loja não está aceitando novos pedidos agora. Tente novamente mais tarde."
            />
          ) : (
            <div className={styles.checkout}>
              <PhysicalCheckoutFlow
                productId={productId}
                priceCents={priceCents}
                shippingMode={shippingMode}
                isAuthenticated={isAuthenticated}
              />
            </div>
          )}

          <div className={cn(styles.checkout, "border-t border-[var(--kv-line)] pt-5")}>
            <SellerInfo seller={seller} creatorSlug={creatorSlug} />
          </div>
        </aside>
      </div>

      <footer className="bg-[var(--kv-red)] text-white">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-6 px-5 py-10 sm:px-8">
          <div className="flex items-center gap-3">
            <KelinMark className="size-7" outer="#fff" inner="#fff" />
            <span className="text-xl font-extrabold tracking-[0.08em] uppercase">{creatorHandle}</span>
          </div>
          <p className="text-sm tracking-[0.04em]">Pagamento via PIX e entrega pelos Correios</p>
        </div>
      </footer>
    </main>
  );
}

function Unavailable({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[4px] bg-[var(--kv-paper)] px-4 py-7 text-center">
      <PackageX className="size-7 text-[var(--kv-red)]" aria-hidden="true" />
      <p className="font-bold">{title}</p>
      <p className="text-sm text-[var(--kv-muted)]">{text}</p>
    </div>
  );
}
