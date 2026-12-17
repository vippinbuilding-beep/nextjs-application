import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { JobBoardView } from "@/components/job-board/job-board-view";
import {
  getCreatorMemberArea,
  getMemberAreaPages,
  getPublicProfile,
  parseCreatorSlug,
} from "@/lib/public-page-data";
import { JOBS_BOARD_PAGE } from "@vippin/core/domain/job-board";

export const metadata: Metadata = {
  title: "Vagas de edição de vídeo",
  robots: { index: false, follow: false },
};

interface MemberJobsPageProps {
  params: Promise<{ creator: string }>;
}

/** Só existe com a página ligada pelo admin; as vagas chegam pela RLS no cliente. */
export default async function MemberJobsPage({ params }: MemberJobsPageProps) {
  const { creator } = await params;
  const profile = await getPublicProfile(parseCreatorSlug(creator));
  const area = profile ? await getCreatorMemberArea(profile.id) : null;
  if (!area) notFound();
  const pages = await getMemberAreaPages(area.id);
  if (!pages.includes(JOBS_BOARD_PAGE)) notFound();

  return <JobBoardView />;
}
