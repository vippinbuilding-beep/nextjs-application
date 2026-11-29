import { ArrowRight, Globe, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { CreatorOwnerToolbar } from "@/components/profile/creator-owner-toolbar";
import { UserAvatar } from "@/components/ui/user-avatar";
import { formatBRL } from "@vippin/core/domain/money";
import { cn } from "@vippin/ui/lib/utils";

import { Branch, KelinMark, Landscape, PillarIcon } from "./kelin-vaz-art";
import { kelinFontVariables } from "./kelin-vaz-fonts";
import styles from "./kelin-vaz.module.css";

export const KELIN_COVER_SRC = "/storefronts/kelin-vaz/livro-capa.jpg";

export interface KelinStoreProduct {
  id: string;
  title: string;
  slug: string;
  priceCents: number;
  type: string;
}

export interface KelinSocial {
  key: string;
  url: string;
  label: string;
  Icon: LucideIcon;
}

interface KelinVazProfileProps {
  profileId: string;
  slug: string;
  handle: string;
  bio: string | null;
  avatarPath: string | null;
  avatarUrl: string | null;
  socials: KelinSocial[];
  products: KelinStoreProduct[];
  isOwner: boolean;
}

export function KelinVazProfile({
  profileId,
  slug,
  handle,
  bio,
  avatarPath,
  avatarUrl,
  socials,
  products,
  isOwner,
}: KelinVazProfileProps) {
  const featured = products.find((p) => p.type === "physical") ?? products[0] ?? null;
  const featuredHref = featured ? `/@${slug}/${featured.slug}` : null;
  const others = products.filter((p) => p.id !== featured?.id);

  return (
    <main className={cn(styles.root, kelinFontVariables)}>
      <header className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 py-6 sm:px-8 sm:py-7">
        <Link href={`/@${slug}`} className="flex items-center gap-3 text-[var(--kv-ink)] no-underline">
          <KelinMark className="size-[30px]" />
          <span className="text-xl font-extrabold tracking-[0.08em] uppercase">{handle}</span>
        </Link>
        <nav aria-label="Seções" className="flex flex-wrap gap-6 text-sm font-semibold tracking-[0.12em]">
          {featuredHref && (
            <Link href={featuredHref} className="text-[var(--kv-ink)] hover:text-[var(--kv-red-text)]">
              O LIVRO
            </Link>
          )}
          <a href="#autora" className="text-[var(--kv-ink)] hover:text-[var(--kv-red-text)]">
            A AUTORA
          </a>
        </nav>
      </header>

      {isOwner && (
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <CreatorOwnerToolbar />
        </div>
      )}

      <section className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-12 px-5 pt-6 sm:px-8 sm:pt-8">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-7">
          <p className="text-[13px] font-semibold tracking-[0.32em] text-[var(--kv-red-text)]">
            LOJA OFICIAL DA AUTORA
          </p>
          <h1 className="text-[clamp(44px,6vw,84px)] leading-[0.98] font-extrabold tracking-[-0.01em] uppercase">
            Uma vida que
            <br />
            faz sentido
          </h1>
          <p className={cn(styles.serif, "max-w-[560px] text-[22px] leading-normal text-[var(--kv-text)]")}>
            Você já se sentiu como se a sua vida estivesse fora de controle, sem equilíbrio ou propósito?
          </p>
          {featuredHref && (
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Link
                href={featuredHref}
                className="inline-flex min-h-[52px] items-center gap-3 rounded-[2px] bg-[var(--kv-red)] px-7 text-[15px] font-bold tracking-[0.1em] text-white hover:bg-[var(--kv-red-text)]"
              >
                QUERO O LIVRO <ArrowRight className="size-[18px]" aria-hidden="true" />
              </Link>
              <span className="text-[15px] text-[var(--kv-muted)]">Livro físico · envio para todo o Brasil</span>
            </div>
          )}
        </div>
        <div className="relative flex min-w-0 flex-[1_1_380px] justify-center py-6">
          <svg viewBox="0 0 400 400" className="absolute inset-0 size-full" aria-hidden="true">
            <Branch transform="translate(40 380) scale(1.3) rotate(-12)" stroke="var(--kv-stone)" strokeWidth={1.6} />
            <Branch
              transform="translate(345 395) scale(1.15) rotate(14)"
              stroke="var(--kv-ink)"
              fill="var(--kv-paper)"
              strokeWidth={1.8}
            />
          </svg>
          <Image
            src={KELIN_COVER_SRC}
            alt="Capa do livro Uma vida que faz sentido, de Kelin Vaz"
            width={1036}
            height={1518}
            priority
            sizes="(max-width: 768px) 78vw, 360px"
            className={cn(styles.cover, "relative h-auto w-[78%] max-w-[360px]")}
          />
        </div>
      </section>

      <Landscape className="mt-6 block h-[220px] w-full sm:h-[360px]" />

      <section className="bg-[var(--kv-ink)] text-[var(--kv-paper)]">
        <ul className="mx-auto grid max-w-[1200px] grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-10 px-5 py-16 text-center sm:px-8 sm:py-[72px]">
          {(
            [
              ["equilibrio", "EQUILÍBRIO"],
              ["proposito", "PROPÓSITO"],
              ["leveza", "LEVEZA"],
            ] as const
          ).map(([kind, label]) => (
            <li key={kind} className="flex flex-col items-center gap-4">
              <PillarIcon kind={kind} />
              <span className="text-[22px] font-extrabold tracking-[0.3em]">{label}</span>
            </li>
          ))}
        </ul>
        <p className={cn(styles.serif, "px-8 pb-16 text-center text-xl text-[var(--kv-on-dark)]")}>
          … no caminho.
        </p>
      </section>

      {featured && featuredHref && (
        <section id="livro" className="mx-auto flex max-w-[1200px] flex-col gap-10 px-5 pt-24 pb-12 sm:px-8">
          <div className="flex flex-col gap-2.5">
            <p className="text-[13px] font-semibold tracking-[0.32em] text-[var(--kv-red-text)]">NA ESTANTE</p>
            <h2 className="text-[40px] font-extrabold uppercase">O livro</h2>
          </div>
          <Link
            href={featuredHref}
            className="flex flex-wrap overflow-hidden rounded-[4px] border border-[var(--kv-line)] bg-white text-[var(--kv-ink)] transition-shadow hover:shadow-[0_24px_48px_-28px_rgb(60_30_20/0.35)]"
          >
            <div className="flex flex-[1_1_320px] items-center justify-center bg-[var(--kv-sand)] p-10">
              <Image
                src={KELIN_COVER_SRC}
                alt=""
                width={1036}
                height={1518}
                sizes="260px"
                className={cn(styles.cover, "h-auto w-[70%] max-w-[260px]")}
              />
            </div>
            <div className="flex flex-[999_1_420px] flex-col justify-center gap-5 p-8 sm:p-12">
              <p className="text-[13px] font-semibold tracking-[0.24em] text-[var(--kv-muted)]">LIVRO FÍSICO</p>
              <h3 className="text-[34px] leading-[1.1] font-extrabold uppercase">{featured.title}</h3>
              <p className="text-[17px] font-medium tracking-[0.18em] text-[var(--kv-text)]">
                EQUILÍBRIO, PROPÓSITO E LEVEZA NO CAMINHO
              </p>
              <div className="flex flex-wrap items-center gap-6 pt-2">
                <span className="text-[32px] font-extrabold">{formatBRL(featured.priceCents)}</span>
                <span className="inline-flex min-h-12 items-center gap-2.5 rounded-[2px] bg-[var(--kv-ink)] px-6 text-sm font-bold tracking-[0.12em] text-white">
                  VER E COMPRAR <ArrowRight className="size-4" aria-hidden="true" />
                </span>
              </div>
            </div>
          </Link>
          {others.length > 0 && (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
              {others.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/@${slug}/${p.slug}`}
                    className="flex h-full flex-col gap-2 rounded-[4px] border border-[var(--kv-line)] bg-white p-6 text-[var(--kv-ink)] hover:border-[var(--kv-red)]"
                  >
                    <span className="font-bold">{p.title}</span>
                    <span className="text-[var(--kv-muted)]">{formatBRL(p.priceCents)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section
        id="autora"
        className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-14 px-5 pt-16 pb-28 sm:px-8"
      >
        <div className="flex flex-[1_1_280px] justify-center">
          <div className="relative size-[280px]">
            <svg viewBox="0 0 280 280" className="absolute inset-0" aria-hidden="true">
              <circle cx="140" cy="140" r="136" fill="none" stroke="var(--kv-red)" strokeWidth="2" strokeDasharray="2 6" />
            </svg>
            <UserAvatar
              userId={profileId}
              name={handle}
              avatarPath={avatarPath}
              avatarUrl={avatarUrl}
              size="xl"
              sizes="248px"
              className="absolute inset-4 size-auto border-0 text-6xl shadow-none"
            />
          </div>
        </div>
        <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-5">
          <p className="text-[13px] font-semibold tracking-[0.32em] text-[var(--kv-red-text)]">A AUTORA</p>
          <h2 className="text-[40px] font-extrabold uppercase">{handle}</h2>
          {bio && <p className="text-lg leading-[1.7] whitespace-pre-line text-[var(--kv-text)]">{bio}</p>}
          {socials.length > 0 && (
            <ul className="flex flex-wrap gap-3 pt-1">
              {socials.map(({ key, url, label, Icon }) => (
                <li key={key}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-2.5 rounded-[2px] border-[1.5px] border-[var(--kv-ink)] px-4 text-sm font-semibold text-[var(--kv-ink)] hover:bg-[var(--kv-ink)] hover:text-white"
                  >
                    {Icon ? <Icon className="size-[18px]" aria-hidden="true" /> : <Globe className="size-[18px]" aria-hidden="true" />}
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <footer className="bg-[var(--kv-red)] text-white">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-6 px-5 py-10 sm:px-8">
          <div className="flex items-center gap-3">
            <KelinMark className="size-7" outer="#fff" inner="#fff" />
            <span className="text-xl font-extrabold tracking-[0.08em] uppercase">{handle}</span>
          </div>
          <p className="text-sm tracking-[0.04em]">
            Pagamento via PIX e entrega pelos Correios ·{" "}
            <Link href="/" className="text-white underline underline-offset-4">
              loja na Vippin
            </Link>
          </p>
        </div>
      </footer>
    </main>
  );
}
