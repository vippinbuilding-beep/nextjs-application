import {
  Globe,
  Instagram,
  Linkedin,
  type LucideIcon,
  Music2,
  Twitch,
  Twitter,
  ArrowRight,
  CalendarDays,
  Hash,
  Youtube,
} from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AskMeProfileButton } from "@/components/ask-me/ask-me-dialog";
import { VisitTracker } from "@/components/visits/visit-tracker";
import { PublicNavBar } from "@/components/navigation/public-nav-bar";
import { CreatorOwnerToolbar } from "@/components/profile/creator-owner-toolbar";
import { CreatorPageTabs } from "@/components/profile/creator-page-tabs";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { formatBRL } from "@vippin/core/domain/money";
import { formatEventShortDay, formatEventTime } from "@/lib/member-events/format";
import { lowestMonthlyCents } from "@/lib/member-area/preview";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { PageShell } from "@vippin/ui/page-shell";
import type { ProductType } from "@vippin/core/models/product";
import type { ProfileLink } from "@vippin/core/models/profile-link";
import { resolveAskMePriceCents } from "@vippin/core/domain/ask-me";
import { isCreatorProfileTab } from "@/lib/creator-profile-tabs";
import { createCreatorMetadata, toAbsoluteUrl } from "@/lib/metadata";
import { JsonLd } from "@/components/seo/json-ld";
import { creatorProfileJsonLd } from "@/lib/structured-data";
import {
  getActiveCreatorProducts,
  getActiveMemberPlans,
  getMemberAreaPreview,
  getCreatorMemberArea,
  getPublicProfile,
  getRequestSupabase,
  getRequestUser,
  parseCreatorSlug,
} from "@/lib/public-page-data";
import Image from "next/image";
import Link from "next/link";
import { MemberAreaCover } from "@/components/member-area/member-area-cover";
import { getCreatorProfileBlocks } from "@/components/profile/creator-profile-blocks";
import { getMemberAreaLogoUrl } from "@/lib/supabase/storage";

interface CreatorPageProps {
  params: Promise<{ creator: string }>;
}

export async function generateMetadata({
  params,
}: CreatorPageProps): Promise<Metadata> {
  const { creator } = await params;
  const profile = await getPublicProfile(parseCreatorSlug(creator));

  if (!profile) {
    return { title: "Criador não encontrado" };
  }

  // Mesma lista da página (cache por request): conta só produtos ativos.
  const products = await getActiveCreatorProducts(profile.id);

  return createCreatorMetadata({
    handle: profile.creator_name ?? profile.slug,
    slug: profile.slug,
    productCount: products.length,
    userId: profile.id,
    avatarPath: profile.avatar_path,
    avatarUrl: profile.avatar_url,
  });
}

const SOCIAL_ICONS: Record<string, LucideIcon> = {
  instagram: Instagram,
  youtube: Youtube,
  linkedin: Linkedin,
  twitch: Twitch,
  x: Twitter,
  tiktok: Music2,
};

const SOCIAL_LABELS: Record<string, string> = {
  instagram: "Instagram",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  twitch: "Twitch",
  x: "X",
  tiktok: "TikTok",
};

/** Dates on the public profile are shown in Brasília time (server render). */
const PROFILE_TIME_ZONE = "America/Sao_Paulo";

export default async function CreatorPage({ params }: CreatorPageProps) {
  const { creator } = await params;

  // Perfil e usuário em paralelo; o perfil vem do cache do generateMetadata.
  const [supabase, profile, authUser] = await Promise.all([
    getRequestSupabase(),
    getPublicProfile(parseCreatorSlug(creator)),
    getRequestUser(),
  ]);

  if (!profile) notFound();

  // Produtos (já carregados pelo generateMetadata) e links em paralelo.
  const [products, memberArea, { data: linkRows }] = await Promise.all([
    getActiveCreatorProducts(profile.id),
    getCreatorMemberArea(profile.id),
    supabase
      .from("profile_links")
      .select("id, creator_id, title, url, image_path, image_mime, sort_order, created_at, updated_at")
      .eq("creator_id", profile.id)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
  ]);

  const links: ProfileLink[] = (linkRows ?? []).map((row) => ({
    id: row.id,
    creatorId: row.creator_id,
    title: row.title,
    url: row.url,
    imagePath: row.image_path ?? undefined,
    imageMime: row.image_mime ?? undefined,
    sortOrder: row.sort_order ?? 0,
    createdAt: row.created_at ? new Date(row.created_at) : new Date(),
    updatedAt: row.updated_at ? new Date(row.updated_at) : new Date(),
  }));

  const handle = profile.creator_name ?? profile.slug;
  const bio = profile.bio?.trim() || null;
  const isOwner = authUser?.id === profile.id;
  const askMeEnabled = Boolean(profile.ask_me_enabled);
  const askMePriceCents = resolveAskMePriceCents(
    askMeEnabled,
    profile.ask_me_price_cents
  );

  const { showArea, showFeed, showInvite } = getCreatorProfileBlocks(
    memberArea?.status,
    products.length,
    links.length,
    isOwner
  );
  const area = showArea ? memberArea : null;
  const [plans, preview] = area
    ? await Promise.all([getActiveMemberPlans(area.id), getMemberAreaPreview(area.id)])
    : [[], null];
  const lowestPrice = lowestMonthlyCents(plans);
  const channelCount = preview?.channels.length ?? 0;
  const nextEvent = preview?.events.find((event) => event.startsAt.getTime() > Date.now()) ?? null;

  const socials = Object.entries(
    (profile.socials as Record<string, string> | null) ?? {}
  ).filter(([key, value]) => value && SOCIAL_ICONS[key]);

  const preferredDefaultTab =
    profile.profile_default_tab && isCreatorProfileTab(profile.profile_default_tab)
      ? profile.profile_default_tab
      : null;

  return (
    <LayoutBackground
      element="main"
      className="flex min-h-svh flex-col"
    >
      <PublicNavBar backFallback="/explore" sticky={false} />
      <VisitTracker scope="creator" targetId={profile.id} disabled={isOwner} />
      <JsonLd
        data={creatorProfileJsonLd({
          name: profile.creator_name ?? profile.name ?? profile.slug,
          slug: profile.slug,
          bio,
          imageUrl:
            profile.avatar_path || profile.avatar_url
              ? toAbsoluteUrl(`/api/profiles/${profile.id}/avatar`)
              : null,
          sameAs: socials.map(([, url]) => url).filter((url) => /^https?:\/\//.test(url)),
        })}
      />
      <PageShell>
        {isOwner && <CreatorOwnerToolbar />}

        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-16">
          <header className="flex min-w-0 flex-col gap-5 break-words">
            <UserAvatar
              userId={profile.id}
              name={handle}
              avatarPath={profile.avatar_path}
              avatarUrl={profile.avatar_url}
              size="xl"
              sizes="112px"
              plain
              className="size-24 sm:size-28"
            />
            <div className="flex flex-col gap-1">
              <h1 className="text-[40px] leading-tight font-semibold sm:text-5xl">{handle}</h1>
              <p className="text-muted-foreground text-base">@{profile.slug}</p>
            </div>
            {bio && <p className="max-w-[65ch] text-lg whitespace-pre-line">{bio}</p>}
            {(askMeEnabled || socials.length > 0) && (
              <div className="flex flex-wrap items-center gap-2">
                {askMeEnabled && (
                  <AskMeProfileButton
                    creatorId={profile.id}
                    creatorName={handle}
                    priceCents={askMePriceCents}
                    isAuthenticated={Boolean(authUser)}
                    isOwner={isOwner}
                  />
                )}
                {socials.length > 0 && (
                  <ul className="flex flex-wrap items-center gap-1">
                    {socials.map(([key, url]) => {
                      const Icon = SOCIAL_ICONS[key] ?? Globe;
                      return (
                        <li key={key}>
                          <Link
                            href={url}
                            aria-label={SOCIAL_LABELS[key] ?? key}
                            className="text-muted-foreground hover:bg-accent hover:text-foreground flex size-11 items-center justify-center rounded-full transition-colors"
                          >
                            <Icon className="size-5" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </header>

          {area && (
            <Card variant="surface" className="gap-0 overflow-hidden p-0">
              {area.cover_path ? (
                <MemberAreaCover
                  areaId={area.id}
                  coverPath={area.cover_path}
                  sizes="380px"
                  priority
                  className="rounded-none"
                />
              ) : (
                <div className="bg-muted flex aspect-video items-center justify-center">
                  {area.logo_path ? (
                    <Image
                      src={getMemberAreaLogoUrl(area.id, area.logo_path)}
                      alt=""
                      width={96}
                      height={96}
                      className="size-20 rounded-2xl object-cover"
                    />
                  ) : (
                    <span aria-hidden className="text-muted-foreground text-4xl font-semibold">
                      {area.name.trim().charAt(0)}
                    </span>
                  )}
                </div>
              )}
              <div className="flex flex-col gap-4 p-6">
                <div className="flex flex-col gap-1.5 break-words">
                  <p className="text-muted-foreground text-sm">Área de membros</p>
                  <h2 className="text-xl font-semibold">{area.name}</h2>
                  {area.description?.trim() && (
                    <p className="text-muted-foreground text-base whitespace-pre-line">
                      {area.description.trim()}
                    </p>
                  )}
                </div>
                {(channelCount > 0 || nextEvent) && (
                  <ul aria-label="Sobre a área" className="flex flex-wrap gap-2 text-[13px] font-medium">
                    {channelCount > 0 && (
                      <li className="border-border flex items-center gap-1.5 rounded-full border px-3 py-1">
                        <Hash className="size-3.5" aria-hidden />
                        {channelCount === 1 ? "1 canal" : `${channelCount} canais`}
                      </li>
                    )}
                    {nextEvent && (
                      <li className="border-border flex items-center gap-1.5 rounded-full border px-3 py-1">
                        <CalendarDays className="size-3.5" aria-hidden />
                        Próxima live {formatEventShortDay(nextEvent.startsAt, PROFILE_TIME_ZONE).toLocaleLowerCase("pt-BR")},{" "}
                        {formatEventTime(nextEvent.startsAt, PROFILE_TIME_ZONE)}
                      </li>
                    )}
                  </ul>
                )}
                <Button asChild size="lg" className="w-full justify-between">
                  <Link href={`/@${profile.slug}/membros`}>
                    {lowestPrice !== null ? `Assinar a partir de ${formatBRL(lowestPrice)}/mês` : "Entrar na área"}
                    <ArrowRight aria-hidden />
                  </Link>
                </Button>
              </div>
            </Card>
          )}
        </div>

        {showFeed && (
          <CreatorPageTabs
            products={products.map((product) => ({
              id: product.id,
              title: product.title,
              description: product.description,
              thumbnailPath: product.thumbnail_path,
              thumbnailWidth: product.thumbnail_width,
              thumbnailHeight: product.thumbnail_height,
              mediaWidth: product.media_width,
              mediaHeight: product.media_height,
              slug: product.slug,
              type: product.type as ProductType,
              priceCents: product.price_cents,
            }))}
            links={links}
            mode="public"
            profile={profile}
            defaultTab={preferredDefaultTab}
          />
        )}
        {showInvite && (
          <div className="flex flex-col items-start gap-4">
            <p>Comece sua vitrine com um produto.</p>
            <Button asChild variant={area ? "secondary" : "default"}>
              <Link href="/products/new">Criar produto</Link>
            </Button>
          </div>
        )}
      </PageShell>
    </LayoutBackground>
  );
}
