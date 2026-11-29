import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CommunityShell } from "@/components/community/community-shell";
import {
  getCreatorMemberArea,
  getPublicProfile,
  parseCreatorSlug,
} from "@/lib/public-page-data";

interface CommunityLayoutProps {
  children: React.ReactNode;
  params: Promise<{ creator: string }>;
}

export async function generateMetadata({ params }: CommunityLayoutProps): Promise<Metadata> {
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
 * Comunidade da área de membros. O servidor só resolve a área (pública se
 * publicada; o dono vê o rascunho pela RLS); canais e posts chegam no
 * cliente, já filtrados pela RLS de quem está logado.
 */
export default async function CommunityLayout({ children, params }: CommunityLayoutProps) {
  const { creator } = await params;
  const profile = await getPublicProfile(parseCreatorSlug(creator));
  if (!profile?.slug) notFound();

  const area = await getCreatorMemberArea(profile.id);
  if (!area) notFound();

  return (
    <CommunityShell
      areaId={area.id}
      areaName={area.name}
      creatorId={profile.id}
      creatorSlug={profile.slug}
      creatorName={profile.creator_name ?? profile.slug}
    >
      {children}
    </CommunityShell>
  );
}
