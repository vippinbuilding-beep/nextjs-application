import {
  Globe,
  Instagram,
  Linkedin,
  type LucideIcon,
  Music2,
  Twitch,
  Twitter,
  ArrowRight,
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
import { cn } from "@vippin/ui/lib/utils";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { PageHeader, PageShell } from "@vippin/ui/page-shell";
import type { ProductType } from "@vippin/core/models/product";
import type { ProfileLink } from "@vippin/core/models/profile-link";
import { resolveAskMePriceCents } from "@vippin/core/domain/ask-me";
import { isCreatorProfileTab } from "@/lib/creator-profile-tabs";
import { createCreatorMetadata, toAbsoluteUrl } from "@/lib/metadata";
import { JsonLd } from "@/components/seo/json-ld";
import { creatorProfileJsonLd } from "@/lib/structured-data";
import {
  getActiveCreatorProducts,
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
      <PageShell width="form">
        {isOwner && <CreatorOwnerToolbar />}

        <div className="flex flex-col gap-8 sm:gap-10">
          <PageHeader
            className="break-words [&_h1]:text-[40px] sm:[&_h1]:text-5xl"
            leading={
              <UserAvatar
                userId={profile.id}
                name={handle}
                avatarPath={profile.avatar_path}
                avatarUrl={profile.avatar_url}
                size="xl"
                sizes="112px"
                className="size-24 sm:size-28 [&>span]:border-0 [&>span:first-child]:hidden"
              />
            }
            title={handle}
            subtitle={`@${profile.slug}`}
            description={
              bio || socials.length > 0 ? (
                <>
                  {bio && <p className="whitespace-pre-line">{bio}</p>}
                  {socials.length > 0 && (
                    <ul className="-ml-3 mt-2 flex flex-wrap items-center gap-1">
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
                </>
              ) : undefined
            }
          />

          {(area || askMeEnabled) && (
            <div
              className={cn(
                "grid gap-6",
                area && "md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:items-center md:gap-10",
              )}
            >
              {area &&
                (area.cover_path ? (
                  <MemberAreaCover
                    areaId={area.id}
                    coverPath={area.cover_path}
                    sizes="(min-width: 768px) 440px, 100vw"
                    priority
                  />
                ) : (
                  <div className="bg-secondary dark:bg-card flex aspect-video items-center justify-center rounded-3xl text-white">
                    {area.logo_path ? (
                      <Image
                        src={getMemberAreaLogoUrl(area.id, area.logo_path)}
                        alt=""
                        width={160}
                        height={160}
                        className="aspect-square w-1/5 object-contain"
                      />
                    ) : (
                      <span aria-hidden className="text-5xl font-semibold">
                        {area.name.trim().charAt(0)}
                      </span>
                    )}
                  </div>
                ))}
              <div className="flex flex-col gap-5">
                {area && (
                  <div className="flex flex-col gap-2 break-words">
                    <h2 className="text-2xl font-semibold sm:text-[28px]">{area.name}</h2>
                    {area.description?.trim() && (
                      <p className="text-muted-foreground line-clamp-3 max-w-[65ch] text-lg">
                        {area.description.trim()}
                      </p>
                    )}
                  </div>
                )}
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                  {area && (
                    <Button asChild size="lg">
                      <Link href={`/@${profile.slug}/membros`}>
                        Entrar na área
                        <ArrowRight aria-hidden />
                      </Link>
                    </Button>
                  )}
                  {askMeEnabled && (
                    <AskMeProfileButton
                      creatorId={profile.id}
                      creatorName={handle}
                      priceCents={askMePriceCents}
                      isAuthenticated={Boolean(authUser)}
                      isOwner={isOwner}
                    />
                  )}
                </div>
              </div>
            </div>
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
