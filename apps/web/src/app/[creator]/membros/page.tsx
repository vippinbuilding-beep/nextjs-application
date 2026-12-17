import { BriefcaseBusiness, Check, ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { MemberAreaCover } from "@/components/member-area/member-area-cover";
import { ChannelsSection } from "@/components/member-area/presentation/channels-section";
import { CreatorBlock } from "@/components/member-area/presentation/creator-block";
import { EventsSection } from "@/components/member-area/presentation/events-section";
import { SubscribeCta } from "@/components/member-area/presentation/subscribe-cta";
import { SubscribePlanButtons } from "@/components/member-area/subscribe-plan-buttons";
import { lowestMonthlyCents } from "@/lib/member-area/preview";
import { resubscribeDescription } from "@/lib/member-area/resubscribe-copy";
import { PublicNavBar } from "@/components/navigation/public-nav-bar";
import { getJobsBoardTeaser } from "@/lib/job-board/teaser";
import { createMemberAreaMetadata } from "@/lib/metadata";
import {
  getActiveMemberPlans,
  getCreatorMemberArea,
  getMemberAreaPages,
  getMemberAreaPreview,
  getPublicProfile,
  getRequestSupabase,
  getRequestUser,
  parseCreatorSlug,
} from "@/lib/public-page-data";
import { communityPath } from "@vippin/core/domain/community";
import { JOBS_BOARD_PAGE, memberJobsPath } from "@vippin/core/domain/job-board";
import { memberAgendaPath } from "@vippin/core/domain/member-event";
import { isMembershipActive } from "@vippin/core/domain/member-area";
import { formatBRL } from "@vippin/core/domain/money";
import type { MembershipStatus } from "@vippin/core/models/member-area";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { PageHeader, PageShell, Section } from "@vippin/ui/page-shell";

interface MemberAreaPageProps {
  params: Promise<{ creator: string }>;
}

export async function generateMetadata({ params }: MemberAreaPageProps): Promise<Metadata> {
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
  return area.status === "active" ? metadata : { ...metadata, robots: { index: false } };
}

/** Benefícios em texto livre: uma linha por item. */
function benefitLines(benefits: string | null): string[] {
  return (benefits ?? "")
    .split("\n")
    .map((line) => line.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
}

export default async function MemberAreaPage({ params }: MemberAreaPageProps) {
  const { creator } = await params;

  const [supabase, profile, authUser] = await Promise.all([
    getRequestSupabase(),
    getPublicProfile(parseCreatorSlug(creator)),
    getRequestUser(),
  ]);
  if (!profile) notFound();

  const area = await getCreatorMemberArea(profile.id);
  if (!area) notFound();

  const isOwner = authUser?.id === profile.id;
  const [plans, preview, membershipResult, pages] = await Promise.all([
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
    getMemberAreaPages(area.id),
  ]);
  const jobsTeaser = pages.includes(JOBS_BOARD_PAGE) ? await getJobsBoardTeaser() : null;

  const membership = membershipResult.data;
  const isMember =
    membership !== null &&
    isMembershipActive({
      status: membership.status as MembershipStatus,
      activeUntil: membership.active_until ? new Date(membership.active_until) : undefined,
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
  const currentPlanAvailable = !!membership?.plan_id && plans.some((plan) => plan.id === membership.plan_id);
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
      !!lastCancelled?.current_period_end && new Date(lastCancelled.current_period_end).getTime() > Date.now();
  }

  const accessUntilLabel = membership?.active_until
    ? new Date(membership.active_until).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })
    : null;

  const handle = profile.creator_name ?? profile.slug;
  const rules = area.rules?.trim() || null;

  // Botão de assinar: só para quem pode assinar (não membro, não dono, área
  // publicada) e com algum plano à venda.
  const lowestCents = lowestMonthlyCents(plans);
  const showSubscribeCta =
    !isMember && !isOwner && area.status === "active" && lowestCents !== null;

  return (
    <LayoutBackground element="main" className="flex min-h-svh flex-col">
      <PublicNavBar backFallback={`/@${profile.slug}`} sticky={false} />
      <PageShell className="gap-16 sm:gap-20">
        {area.status !== "active" && (
          <p className="bg-secondary text-secondary-foreground w-fit rounded-full px-4 py-2 text-sm font-medium">
            Rascunho: só você vê esta página.{" "}
            <Link href="/painel/membros" className="underline underline-offset-4">
              Publicar no painel
            </Link>
          </p>
        )}

        <div className="flex flex-col gap-10">
          {area.cover_path && (
            <MemberAreaCover
              areaId={area.id}
              coverPath={area.cover_path}
              alt={area.name}
              priority
              sizes="(min-width: 1152px) 1088px, 100vw"
            />
          )}
          <PageHeader
            title={area.name}
            actions={
              isMember || isOwner ? (
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="lg">
                    <Link href={communityPath(profile.slug)}>Entrar na comunidade</Link>
                  </Button>
                  <Button asChild size="lg" variant="outline">
                    <Link href={memberAgendaPath(profile.slug)}>Ver agenda</Link>
                  </Button>
                </div>
              ) : showSubscribeCta ? (
                <SubscribeCta
                  label={`Assinar a partir de ${formatBRL(lowestCents)}/mês`}
                  targetId="planos"
                />
              ) : undefined
            }
            description={
              area.description ? (
                <p className="whitespace-pre-line break-words">{area.description}</p>
              ) : undefined
            }
          />
          <CreatorBlock
            creatorId={profile.id}
            name={handle}
            slug={profile.slug}
            avatarPath={profile.avatar_path}
            avatarUrl={profile.avatar_url}
            bio={profile.bio}
          />
        </div>

        {preview && <ChannelsSection channels={preview.channels} />}
        {preview && <EventsSection events={preview.events} />}

        {jobsTeaser && (
          <Section
            title="Vagas de edição de vídeo"
            description={`${jobsTeaser.openCount.toLocaleString("pt-BR")} vagas abertas hoje, de ${jobsTeaser.sourceCount} ${jobsTeaser.sourceCount === 1 ? "fonte" : "fontes"}, atualizadas todo dia. Só para membros.`}
          >
            <div className="flex flex-wrap items-center gap-4">
              <span className="bg-secondary text-secondary-foreground flex size-12 items-center justify-center rounded-2xl">
                <BriefcaseBusiness className="size-5" aria-hidden />
              </span>
              <p className="text-muted-foreground max-w-[65ch] text-lg">
                YT Jobs, LinkedIn, Indeed, X, Reddit e mais, revisadas e resumidas em português, com filtros por
                formato, valor e idioma.
              </p>
              {(isMember || isOwner) && (
                <Button asChild variant="outline">
                  <Link href={memberJobsPath(profile.slug)}>Ver vagas</Link>
                </Button>
              )}
            </div>
          </Section>
        )}

        <Section
          id="planos"
          className="scroll-mt-8"
          title="Planos"
          description={
            canResubscribe
              ? resubscribeDescription({ accessUntilLabel, currentPlanAvailable, hasPaidDaysLeft })
              : isMember
              ? "Você já é membro desta área."
              : "Assinatura no cartão, renovada automaticamente. Cancele quando quiser: o acesso vai até o fim do período pago."
          }
        >
          {plans.length === 0 ? (
            <p className="text-muted-foreground">Nenhum plano disponível no momento.</p>
          ) : (
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {plans.map((plan) => {
                const lines = benefitLines(plan.benefits);
                const isCurrent = isMember && !canResubscribe && membership?.plan_id === plan.id;
                return (
                  <li key={plan.id}>
                    <Card className="h-full gap-5 px-6">
                      <div className="flex flex-col gap-1">
                        <h3 className="text-lg font-semibold">{plan.name}</h3>
                        <p className="text-3xl font-semibold tracking-tight">
                          {formatBRL(plan.price_cents)}
                          <span className="text-muted-foreground text-base font-normal">
                            {" "}
                            por mês
                          </span>
                        </p>
                        {plan.annual_price_cents != null && (
                          <p className="text-muted-foreground text-sm">
                            ou {formatBRL(plan.annual_price_cents)} por ano
                          </p>
                        )}
                      </div>
                      {lines.length > 0 && (
                        <ul className="flex flex-col gap-2">
                          {lines.map((line, index) => (
                            <li key={index} className="flex gap-2">
                              <Check
                                className="text-muted-foreground mt-0.5 size-4 shrink-0"
                                aria-hidden
                              />
                              <span>{line}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="mt-auto">
                        {isCurrent ? (
                          <p className="text-sm font-medium">Seu plano</p>
                        ) : canResubscribe && membership?.plan_id !== plan.id ? (
                          // Enquanto o acesso corre, só o mesmo plano (mensal ou
                          // anual): os dias pagos valem para ele.
                          <p className="text-muted-foreground text-sm">
                            Disponível quando seu acesso atual acabar.
                          </p>
                        ) : (isMember && !canResubscribe) || isOwner || area.status !== "active" ? null : (
                          <SubscribePlanButtons
                            planId={plan.id}
                            monthlyCents={plan.price_cents}
                            annualCents={plan.annual_price_cents ?? null}
                            loggedIn={!!authUser}
                            returnPath={`/@${profile.slug}/membros`}
                          />
                        )}
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        {rules && (
          // Recolhidas, sem JS.
          <details className="group">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
              <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Regras da comunidade</h2>
              <ChevronDown
                className="text-muted-foreground size-5 transition-transform duration-200 group-open:rotate-180"
                aria-hidden
              />
            </summary>
            <p className="text-muted-foreground mt-6 max-w-[65ch] whitespace-pre-line break-words text-lg">
              {rules}
            </p>
          </details>
        )}

        {/* Altura da barra fixa de assinar no celular: não cobre o fim da página. */}
        {showSubscribeCta && <div aria-hidden className="-mt-16 h-20 sm:hidden" />}
      </PageShell>
    </LayoutBackground>
  );
}
