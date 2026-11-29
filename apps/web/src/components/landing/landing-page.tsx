"use client";

import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Heart,
  Link2,
  Lock,
  Rocket,
  ShieldCheck,
  Store,
  Truck,
  Wallet,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef } from "react";

import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@vippin/ui/button";
import { ScreenLoading } from "@vippin/ui/screen-loading";
import { useCurrentReturnPath } from "@/hooks/use-current-return-path";
import { buildLoginUrl } from "@/lib/auth/login-url";
import { SiteLogo } from "@/components/ui/site-logo";

import { LandingNavbar } from "./landing-navbar";
import { InstallAppButton } from "@/components/pwa/install-app-button";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { ContactEmailLink } from "@/components/ui/contact-email-link";
import { JsonLd } from "@/components/seo/json-ld";
import { organizationAndWebsiteJsonLd } from "@/lib/structured-data";
import type { FeaturedCreator } from "@/lib/featured-creator";
import { usePointerVars } from "@vippin/ui/lib/pointer-vars";
import { RevealGroup } from "@vippin/ui/reveal-group";

import { HeroShowcase } from "./hero-showcase";
import { Magnetic, PointerGlow, scrollDrawStyle } from "./landing-motion";


const CREATOR_FEATURES = [
  {
    icon: Store,
    title: "Sua própria vitrine",
    description:
      "Um perfil público com link exclusivo (vippin.com.br/@você) para reunir seus produtos e links em um só lugar.",
  },
  {
    icon: Wallet,
    title: "Receba direto no Pix",
    description:
      "Comece só com o seu nome. Os dados para receber você preenche quando for vender, e o saque cai na sua chave Pix.",
  },
  {
    icon: Truck,
    title: "Etiqueta e rastreio",
    description:
      "Gere a etiqueta pela Vippin, poste nos Correios e acompanhe a entrega. Seu comprador acompanha também.",
  },
  {
    icon: BarChart3,
    title: "Preços que você define",
    description:
      "Você decide preço, estoque e quem paga o frete de cada produto, e vê quanto sobra antes de publicar.",
  },
] as const;

const CONSUMER_FEATURES = [
  {
    icon: Heart,
    title: "Compre de quem você admira",
    description:
      "Produtos direto do criador que te inspira, sem intermediários.",
  },
  {
    icon: Zap,
    title: "Pague com Pix",
    description:
      "QR code ou copia e cola: o pagamento é confirmado na hora.",
  },
  {
    icon: Truck,
    title: "Acompanhe a entrega",
    description:
      "Em Meus pedidos você vê o rastreio do pagamento até a sua porta.",
  },
  {
    icon: BadgeCheck,
    title: "Compra protegida",
    description:
      "O valor só é liberado para o criador depois que a entrega é confirmada.",
  },
] as const;

const STEPS = [
  {
    number: "01",
    title: "Crie sua conta",
    description:
      "Entre com o Google em segundos. Escolha se quer vender ou só comprar.",
  },
  {
    number: "02",
    title: "Monte seu perfil",
    description:
      "Criadores escolhem um nome e a página já está no ar. O resto se completa aos poucos.",
  },
  {
    number: "03",
    title: "Compartilhe e venda",
    description:
      "Divulgue seu link exclusivo. Sua audiência compra e você recebe. Simples assim.",
  },
] as const;

const TRUST_BADGES = [
  { icon: ShieldCheck, label: "Compra protegida" },
  { icon: Lock, label: "Login seguro com Google" },
  { icon: Zap, label: "Pagamento via Pix" },
  { icon: Truck, label: "Rastreio da entrega" },
] as const;

/** Coluna de recursos (criadores ou compradores): lista aberta, sem cards. */
function FeatureColumn({
  title,
  lead,
  features,
}: {
  title: string;
  lead: string;
  features: readonly { icon: React.ComponentType<{ className?: string }>; title: string; description: string }[];
}) {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h3 className="text-2xl font-semibold tracking-tight">{title}</h3>
        <p className="text-muted-foreground max-w-[52ch]">{lead}</p>
      </div>
      <RevealGroup as="ul" className="flex flex-col gap-7" itemClassName="group flex gap-4">
        {features.map((feature) => (
          <Fragment key={feature.title}>
            <span className="bg-muted flex size-11 shrink-0 items-center justify-center rounded-xl transition-transform duration-[420ms] ease-spring-bouncy group-hover:-rotate-8 group-hover:scale-110">
              <feature.icon className="size-5" />
            </span>
            <span className="flex flex-col gap-1">
              <span className="font-semibold">{feature.title}</span>
              <span className="text-muted-foreground leading-relaxed">{feature.description}</span>
            </span>
          </Fragment>
        ))}
      </RevealGroup>
    </div>
  );
}

/** Nome da linha do tempo de rolagem dos passos (CSS `view-timeline`). */
const STEPS_TIMELINE = "--landing-steps";

/**
 * "Como funciona": a linha de cada passo se desenha conforme a rolagem.
 * CSS puro (scroll-driven). O rótulo fica sempre com contraste total.
 */
function StepsTimeline() {
  return (
    <ol
      className="mt-14 grid gap-12 md:grid-cols-3 md:gap-10"
      style={{ viewTimelineName: STEPS_TIMELINE } as React.CSSProperties}
    >
      {STEPS.map((step, index) => {
        const start = 8 + index * 12;
        const end = start + 12;
        return (
          <li key={step.number} className="relative flex flex-col gap-3 pt-6">
            <span aria-hidden className="bg-border absolute inset-x-0 top-0 h-px" />
            <span
              aria-hidden
              className="scroll-draw bg-aurora absolute inset-x-0 -top-px h-0.5 origin-left rounded-full"
              style={scrollDrawStyle(STEPS_TIMELINE, start, end)}
            />
            <span className="text-ring text-sm font-semibold">Passo {index + 1}</span>
            <h3 className="text-xl font-semibold">{step.title}</h3>
            <p className="text-muted-foreground leading-relaxed">{step.description}</p>
          </li>
        );
      })}
    </ol>
  );
}

export function LandingPage({ featuredCreator }: { featuredCreator: FeaturedCreator | null }) {
  const returnPath = useCurrentReturnPath();
  const router = useRouter();
  const { user, loading } = useAuth();
  const heroRef = useRef<HTMLElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  usePointerVars(heroRef);
  usePointerVars(ctaRef);

  useEffect(() => {
    if (!loading && user) {
      router.refresh();
    }
  }, [loading, user, router]);

  // The server only renders this page for logged-out visitors, so while the
  // session loads we show the landing itself (crawlers and first paint get
  // the content). The loader is only for someone who just logged in here.
  if (!loading && user) {
    return <ScreenLoading />;
  }

  return (
    <LayoutBackground
      element="div"
      className="overflow-x-clip text-foreground">
      <JsonLd data={organizationAndWebsiteJsonLd()} />
      <LandingNavbar />

      {/* HERO */}
      <section
        ref={heroRef}
        className="relative overflow-hidden px-5 pt-32 pb-20 sm:px-8 sm:pt-40 sm:pb-28"
      >
        <PointerGlow className="-z-10" />
        <div className="mx-auto grid w-full max-w-6xl items-center gap-14 lg:grid-cols-[1.1fr_1fr] lg:gap-10">
          <div className="flex flex-col items-start gap-8">
            <h1 className="max-w-4xl text-balance text-5xl font-semibold leading-[1.02] tracking-[-0.035em] sm:text-6xl xl:text-7xl">
              Venda para quem já acompanha você
            </h1>
            <p className="text-muted-foreground max-w-[56ch] text-pretty text-lg leading-relaxed sm:text-xl">
              No Vippin, criadores vendem produtos direto para a audiência, com Pix
              e etiqueta de envio, e quem compra acompanha cada pedido em um só lugar.
            </p>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Magnetic>
                <Button asChild size="lg" className="w-full sm:w-auto">
                  <Link href={buildLoginUrl({ role: "creator", next: returnPath })}>
                    <Rocket className="size-5" />
                    Começar como criador
                  </Link>
                </Button>
              </Magnetic>
              <Button asChild size="lg" variant="outline" className="w-full sm:w-auto">
                <Link href="explore">
                  Explorar produtos
                  <ArrowRight className="size-5" />
                </Link>
              </Button>
            </div>
            {/* O botão só aparece depois da hidratação (e só no celular):
                o espaço fica reservado para não empurrar a vitrine (CLS). */}
            <div className="min-h-10 w-full max-w-xs md:hidden">
              <InstallAppButton className="max-w-xs" />
            </div>
            <ul className="text-muted-foreground flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
              {TRUST_BADGES.map((badge) => (
                <li key={badge.label} className="inline-flex items-center gap-2">
                  <badge.icon className="text-ring size-4" />
                  {badge.label}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex justify-center lg:justify-end">
            <HeroShowcase creator={featuredCreator} />
          </div>
        </div>
      </section>

      {/* DOIS LADOS */}
      <section className="mx-auto w-full max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
        <RevealGroup className="flex max-w-3xl flex-col gap-4">
          <h2 className="text-balance text-4xl font-semibold tracking-[-0.03em] sm:text-5xl">
            Feito para os dois lados da mesa
          </h2>
          <p className="text-muted-foreground max-w-[60ch] text-lg leading-relaxed">
            Seja você quem vende ou quem compra, o Vippin conecta os dois
            com uma experiência simples, bonita e segura.
          </p>
        </RevealGroup>

        <div className="mt-16 grid gap-16 lg:grid-cols-2 lg:gap-20">
          <FeatureColumn
            title="Para criadores"
            lead="Tudo que você precisa para vender, enviar e receber."
            features={CREATOR_FEATURES}
          />
          <FeatureColumn
            title="Para quem compra"
            lead="Compre dos criadores que você segue e acompanhe cada pedido."
            features={CONSUMER_FEATURES}
          />
        </div>
      </section>

      {/* COMO FUNCIONA (sequência real: números fazem sentido aqui) */}
      <section className="mx-auto w-full max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
        <RevealGroup>
          <h2 className="text-balance text-4xl font-semibold tracking-[-0.03em] sm:text-5xl">Como funciona</h2>
        </RevealGroup>
        <StepsTimeline />
      </section>

      {/* CTA FINAL */}
      <section className="mx-auto w-full max-w-6xl px-5 pb-24 sm:px-8 sm:pb-32">
        <div
          ref={ctaRef}
          className="bg-card shadow-surface relative overflow-hidden rounded-[32px] px-6 py-16 sm:px-14 sm:py-20"
        >
          <PointerGlow />
          <div className="relative flex max-w-2xl flex-col items-start gap-6">
            <h2 className="text-balance text-4xl font-semibold tracking-[-0.03em] sm:text-5xl">
              Pronto para começar?
            </h2>
            <p className="text-muted-foreground text-lg">
              Crie sua conta gratuitamente e comece a vender ou a comprar hoje mesmo.
            </p>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Magnetic>
                <Button asChild size="lg" className="w-full sm:w-auto">
                  <Link href={buildLoginUrl({ role: "creator", next: returnPath })}>
                    <Rocket className="size-5" />
                    Quero vender
                  </Link>
                </Button>
              </Magnetic>
              <Button asChild size="lg" variant="outline" className="w-full sm:w-auto">
                <Link href="explore">
                  <Link2 className="size-5" />
                  Quero comprar
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-border border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-8 gap-y-4 px-5 py-10 sm:px-8">
          <SiteLogo size={28} nameClassName="text-base" className="w-auto" />
          <p className="text-muted-foreground text-sm">
            © {new Date().getFullYear()} Vippin. Conhecimento que gera renda.
          </p>
          <div className="sm:ml-auto">
            <ContactEmailLink />
          </div>
        </div>
      </footer>
    </LayoutBackground>
  );
}
