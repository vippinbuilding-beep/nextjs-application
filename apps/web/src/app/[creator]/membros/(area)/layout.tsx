import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CommunityShell } from "@/components/community/community-shell";
import { JOBS_BOARD_PAGE } from "@vippin/core/domain/job-board";
import {
  getCreatorMemberArea,
  getMemberAreaButtonColor,
  getMemberAreaPages,
  getPublicProfile,
  parseCreatorSlug,
} from "@/lib/public-page-data";

interface MemberAreaLayoutProps {
  children: React.ReactNode;
  params: Promise<{ creator: string }>;
}

export async function generateMetadata({ params }: MemberAreaLayoutProps): Promise<Metadata> {
  const { creator } = await params;
  const profile = await getPublicProfile(parseCreatorSlug(creator));
  const area = profile ? await getCreatorMemberArea(profile.id) : null;
  return {
    title: area ? `Comunidade de ${area.name}` : "Comunidade",
    // Conteúdo só para membros: nunca vai para busca.
    robots: { index: false, follow: false },
  };
}

/**
 * Casca da área do membro (comunidade, agenda e vagas). O servidor só resolve a área
 * (pública se publicada; o dono vê o rascunho pela RLS); canais, posts e
 * eventos chegam no cliente, já filtrados pela RLS de quem está logado.
 */
export default async function MemberAreaLayout({ children, params }: MemberAreaLayoutProps) {
  const { creator } = await params;
  const profile = await getPublicProfile(parseCreatorSlug(creator));
  if (!profile?.slug) notFound();

  const area = await getCreatorMemberArea(profile.id);
  if (!area) notFound();
  const [pages, buttonColor] = await Promise.all([
    getMemberAreaPages(area.id),
    getMemberAreaButtonColor(area.id),
  ]);

  return (
    <CommunityShell
      areaId={area.id}
      areaName={area.name}
      areaCoverPath={area.cover_path ?? undefined}
      areaBannerPath={area.banner_path ?? undefined}
      areaLogoPath={area.logo_path ?? undefined}
      buttonColor={buttonColor}
      creatorId={profile.id}
      creatorSlug={profile.slug}
      creatorName={profile.creator_name ?? profile.slug}
      jobsEnabled={pages.includes(JOBS_BOARD_PAGE)}
    >
      {children}
    </CommunityShell>
  );
}
