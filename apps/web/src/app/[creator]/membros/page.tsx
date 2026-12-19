import { Check, Eye } from "lucide-react";

import "./noir.css";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CheckoutDialogLoader } from "@/components/member-area/checkout/checkout-dialog-loader";
import { PurchaseCard } from "@/components/member-area/checkout/purchase-card";
import { MemberAreaCover } from "@/components/member-area/member-area-cover";
import { AreaFacts } from "@/components/member-area/presentation/area-facts";
import { EventsSection } from "@/components/member-area/presentation/events-section";
import { MediaGallery } from "@/components/member-area/presentation/media-gallery";
import { ReviewsSection } from "@/components/member-area/presentation/reviews-section";
import { SubscribeCta } from "@/components/member-area/presentation/subscribe-cta";
import { PublicNavBar } from "@/components/navigation/public-nav-bar";
import {
  getMemberAreaDescriptionMock,
  getMemberAreaGalleryMock,
  getMemberAreaReviewsMock,
  previewAnnualCents,
  previewPixEnabled,
} from "@/lib/member-area/gallery-mock";
import { lowestMonthlyCents } from "@/lib/member-area/preview";
import { resubscribeDescription } from "@/lib/member-area/resubscribe-copy";
import {
  BUYER_PREVIEW_PARAM,
  buyerPreviewHref,
  resolveMemberAreaCtaState,
  resolveViewerMode,
} from "@/lib/member-area/viewer-mode";
import { createMemberAreaMetadata } from "@/lib/metadata";
import {
  getActiveMemberPlans,
  getCreatorMemberArea,
  getMemberAreaPreview,
  getPublicProfile,
  getRequestSupabase,
  getRequestUser,
  parseCreatorSlug,
} from "@/lib/public-page-data";
import { communityPath } from "@vippin/core/domain/community";
import {
  isMembershipActive,
  memberAreaPublicPath,
} from "@vippin/core/domain/member-area";
import { formatBRL } from "@vippin/core/domain/money";
import type { MembershipStatus } from "@vippin/core/models/member-area";
import { Button } from "@vippin/ui/button";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { PageShell } from "@vippin/ui/page-shell";
import { getMemberAreaMedia } from "@/lib/member-area/media-server";
import { getMemberAreaReviews } from "@/lib/member-area/reviews-server";
import { isPixAutomaticEnabled } from "@/lib/member-subscriptions/subscribe-server";

interface MemberAreaPageProps {
  params: Promise<{ creator: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({
  params,
}: Pick<MemberAreaPageProps, "params">): Promise<Metadata> {
  const { creator } = await params;
  const profile = await getPublicProfile(parseCreatorSlug(creator));
  if (!profile) return { title: "Criador não encontrado" };

  const area = await getCreatorMemberArea(profile.id);
  if (!area) return { title: "Área de membros não encontrada" };

  const metadata = createMemberAreaMetadata({
    areaName: area.name,
    areaId: area.id,
    description: area.description,
    coverPath: area.cover_path,
    handle: profile.creator_name ?? profile.slug,
    slug: profile.slug,
  });
  // Rascunho (só o dono vê) não vai para busca.
  return area.status === "active"
    ? metadata
    : { ...metadata, robots: { index: false } };
}

/** Benefícios em texto livre: uma linha por item. */
function benefitLines(benefits: string | null): string[] {
  return (benefits ?? "")
    .split("\n")
    .map((line) => line.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
}

type DescriptionBlock =
  { kind: "paragraph"; text: string } | { kind: "list"; items: string[] };

/** Quebra a descrição em parágrafos e listas (linhas que começam com "-"). */
function parseDescriptionBlocks(description: string): DescriptionBlock[] {
  const blocks: DescriptionBlock[] = [];
  const paragraphLines: string[] = [];
  const listItems: string[] = [];

  function flushParagraph() {
    if (paragraphLines.length > 0) {
      blocks.push({ kind: "paragraph", text: paragraphLines.join("\n") });
      paragraphLines.length = 0;
    }
  }

  function flushList() {
    if (listItems.length > 0) {
      blocks.push({ kind: "list", items: [...listItems] });
      listItems.length = 0;
    }
  }

  for (const rawLine of description.split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }
    if (/^-\s+/.test(trimmed)) {
      flushParagraph();
      listItems.push(trimmed.replace(/^-\s+/, "").trim());
    } else {
      flushList();
      paragraphLines.push(trimmed);
    }
  }

  flushParagraph();
  flushList();
  return blocks;
}

export default async function MemberAreaPage({
  params,
  searchParams,
}: MemberAreaPageProps) {
  const [{ creator }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);

  const [supabase, profile, authUser] = await Promise.all([
    getRequestSupabase(),
    getPublicProfile(parseCreatorSlug(creator)),
    getRequestUser(),
  ]);
  if (!profile) notFound();

  const area = await getCreatorMemberArea(profile.id);
  if (!area) notFound();

  const isOwner = authUser?.id === profile.id;
  const viewerMode = resolveViewerMode(
    isOwner,
    resolvedSearchParams[BUYER_PREVIEW_PARAM],
  );
  const isBuyerPreview = viewerMode === "buyer_preview";
  const [plans, preview, membershipResult] = await Promise.all([
    getActiveMemberPlans(area.id),
    getMemberAreaPreview(area.id),
    authUser && !isOwner
      ? supabase
          .from("memberships")
          .select("status, active_until, plan_id, source")
          .eq("area_id", area.id)
          .eq("user_id", authUser.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const membership = membershipResult.data;
  const isMember =
    membership !== null &&
    isMembershipActive({
      status: membership.status as MembershipStatus,
      activeUntil: membership.active_until
        ? new Date(membership.active_until)
        : undefined,
    });

  // Assinante que cancelou: o acesso segue até o fim do período e ele pode
  // assinar de novo (voltar atrás ou trocar de plano/intervalo).
  let canResubscribe = false;
  if (isMember && membership?.source === "subscription" && authUser) {
    const { count } = await supabase
      .from("member_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("area_id", area.id)
      .eq("user_id", authUser.id)
      .in("status", ["ativa", "inadimplente"]);
    canResubscribe = (count ?? 0) === 0;
  }

  // Os dias que faltam só passam para o mesmo plano, se ele ainda está à
  // venda, e só se ainda há período pago (a carência de quem estava em
  // atraso não conta).
  const currentPlanAvailable =
    !!membership?.plan_id &&
    plans.some((plan) => plan.id === membership.plan_id);
  let hasPaidDaysLeft = false;
  if (canResubscribe && authUser) {
    const { data: lastCancelled } = await supabase
      .from("member_subscriptions")
      .select("current_period_end")
      .eq("area_id", area.id)
      .eq("user_id", authUser.id)
      .eq("status", "cancelada")
      .order("canceled_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    hasPaidDaysLeft =
      !!lastCancelled?.current_period_end &&
      new Date(lastCancelled.current_period_end).getTime() > Date.now();
  }

  const accessUntilLabel = membership?.active_until
    ? new Date(membership.active_until).toLocaleDateString("pt-BR", {
        timeZone: "America/Sao_Paulo",
      })
    : null;

  const handle = profile.creator_name ?? profile.slug;
  const isDraft = area.status !== "active";

  // Enquanto as migrations da galeria não estão no banco, a leitura falha:
  // a página segue sem galeria (e com os dados de exemplo em dev).
  const realGallery = await getMemberAreaMedia(area.id).catch(
    (error: unknown) => {
      console.warn(
        "[membros] galeria indisponível (migrations aplicadas?):",
        error,
      );
      return [];
    },
  );
  const galleryItems =
    realGallery.length > 0 ? realGallery : getMemberAreaGalleryMock();
  // Sem as migrations das avaliações a leitura falha: segue sem elas (e com
  // as de exemplo em dev).
  const realReviews = await getMemberAreaReviews(area.id).catch(
    (error: unknown) => {
      console.warn(
        "[membros] avaliações indisponíveis (migrations aplicadas?):",
        error,
      );
      return [];
    },
  );
  const reviews =
    realReviews.length > 0 ? realReviews : getMemberAreaReviewsMock();
  const description = getMemberAreaDescriptionMock(area.description);
  const descriptionBlocks = description
    ? parseDescriptionBlocks(description)
    : [];

  const lowestCents = lowestMonthlyCents(plans);
  const {
    showSubscribeCta,
    canStartCheckout,
    showMemberShortcuts,
    hideCheckoutForDraft,
    previewOnlyCheckout,
  } = resolveMemberAreaCtaState({
    viewerMode,
    isMember,
    isDraft,
    hasPlans: plans.length > 0,
    hasLowestPrice: lowestCents !== null,
    canResubscribe,
    currentPlanAvailable,
  });

  const resubscribeNotice = canResubscribe
    ? resubscribeDescription({
        accessUntilLabel,
        currentPlanAvailable,
        hasPaidDaysLeft,
      })
    : null;

  const checkoutPlans = plans.map((plan) => ({
    id: plan.id,
    name: plan.name,
    monthlyCents: plan.price_cents,
    annualCents: previewAnnualCents(
      plan.price_cents,
      plan.annual_price_cents ?? null,
    ),
    benefits: benefitLines(plan.benefits),
  }));

  return (
    <LayoutBackground
      element="main"
      className="dark noir flex min-h-svh flex-col"
    >
      <PublicNavBar backFallback={`/@${profile.slug}`} sticky={false} />
      <PageShell width="wide" className="gap-8 sm:gap-10">
        {(isDraft || isBuyerPreview) && (
          <div className="flex flex-wrap items-center gap-2">
            {isBuyerPreview && (
              <p className="bg-secondary text-secondary-foreground w-fit rounded-full px-4 py-2 text-sm font-medium">
                Você está vendo como comprador.{" "}
                <Link
                  href={memberAreaPublicPath(profile.slug)}
                  className="underline underline-offset-4"
                >
                  Voltar à visão do criador
                </Link>
              </p>
            )}
            {isDraft && (
              <p className="bg-secondary text-secondary-foreground w-fit rounded-full px-4 py-2 text-sm font-medium">
                Rascunho: só você vê esta página.{" "}
                <Link
                  href="/painel/membros"
                  className="underline underline-offset-4"
                >
                  Publicar no painel
                </Link>
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
            {area.name}
          </h1>
          {viewerMode === "owner" && (
            <Button asChild variant="outline">
              <Link href={buyerPreviewHref(profile.slug)}>
                <Eye className="size-4" aria-hidden />
                Ver como comprador
              </Link>
            </Button>
          )}
        </div>

        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-10">
          <div className="flex min-w-0 flex-col gap-12 sm:gap-16">
            <div className="flex flex-col gap-6">
              {galleryItems.length > 0 ? (
                <MediaGallery items={galleryItems} />
              ) : area.cover_path ? (
                <MemberAreaCover
                  areaId={area.id}
                  coverPath={area.cover_path}
                  alt={area.name}
                  priority
                  sizes="(min-width: 1280px) 880px, 100vw"
                  className="rounded-xl"
                />
              ) : null}

              <AreaFacts
                lowestMonthlyCents={lowestCents}
                creatorId={profile.id}
                creatorName={handle}
                creatorSlug={profile.slug}
                creatorAvatarPath={profile.avatar_path}
                creatorAvatarUrl={profile.avatar_url}
              />

              <div className="lg:hidden">
                {showMemberShortcuts ? (
                  <div className="flex flex-wrap gap-2.5">
                    <Button asChild size="lg">
                      <Link href={communityPath(profile.slug)}>
                        Entrar na comunidade
                      </Link>
                    </Button>
                  </div>
                ) : canResubscribe ? (
                  <div className="flex flex-col gap-3">
                    {resubscribeNotice && (
                      <p className="text-muted-foreground text-sm leading-relaxed">
                        {resubscribeNotice}
                      </p>
                    )}
                    {canStartCheckout && (
                      <SubscribeCta label="Assinar de novo" />
                    )}
                    <div className="flex flex-wrap gap-2.5">
                      <Button asChild size="lg" variant="outline">
                        <Link href={communityPath(profile.slug)}>
                          Entrar na comunidade
                        </Link>
                      </Button>
                    </div>
                  </div>
                ) : hideCheckoutForDraft ? null : showSubscribeCta &&
                  lowestCents !== null ? (
                  <SubscribeCta
                    label={`Entrar por ${formatBRL(lowestCents)}/mês`}
                  />
                ) : (
                  <p className="text-muted-foreground text-sm">
                    Nenhum plano disponível no momento.
                  </p>
                )}
              </div>

              {descriptionBlocks.length > 0 && (
                <div className="mt-2 flex max-w-[65ch] flex-col gap-4 text-base leading-relaxed sm:text-lg">
                  {descriptionBlocks.map((block, index) =>
                    block.kind === "list" ? (
                      <ul key={index} className="flex flex-col gap-2.5">
                        {block.items.map((item, itemIndex) => (
                          <li
                            key={itemIndex}
                            className="flex items-start gap-2.5"
                          >
                            <Check
                              className="text-muted-foreground mt-1 size-4 shrink-0"
                              aria-hidden
                            />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p
                        key={index}
                        className="text-muted-foreground whitespace-pre-line break-words"
                      >
                        {block.text}
                      </p>
                    ),
                  )}
                </div>
              )}
            </div>

            <ReviewsSection reviews={reviews} />

            {preview && <EventsSection events={preview.events} />}
          </div>

          <aside className="hidden lg:block" aria-label="Resumo da área">
            <PurchaseCard
              areaId={area.id}
              areaName={area.name}
              coverPath={area.cover_path}
              description={description}
              creatorSlug={profile.slug}
              lowestMonthlyCents={lowestCents}
              isDraft={hideCheckoutForDraft}
              isOwner={viewerMode === "owner"}
              isMember={isMember}
              canResubscribe={canResubscribe}
              canStartCheckout={canStartCheckout}
              resubscribeNotice={resubscribeNotice}
            />
          </aside>
        </div>

        {/* Altura da barra fixa de assinar no celular/tablet: não cobre o fim da página. */}
        {canStartCheckout && (
          <div aria-hidden className="-mt-8 h-20 lg:hidden" />
        )}
      </PageShell>

      {canStartCheckout && (
        <CheckoutDialogLoader
          areaName={area.name}
          creatorSlug={profile.slug}
          plans={checkoutPlans}
          loggedIn={!!authUser}
          pixEnabled={previewPixEnabled(isPixAutomaticEnabled())}
          previewOnly={previewOnlyCheckout}
          resubscribePlanId={
            canResubscribe ? (membership?.plan_id ?? null) : null
          }
          resubscribeNotice={resubscribeNotice}
        />
      )}
    </LayoutBackground>
  );
}
