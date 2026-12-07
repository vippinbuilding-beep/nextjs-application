import type { Metadata } from "next";

import { MemberEventView } from "@/components/member-events/member-event-view";

export const metadata: Metadata = {
  title: "Evento",
  robots: { index: false, follow: false },
};

interface MemberEventPageProps {
  params: Promise<{ event: string }>;
}

/** Evento só para membros: dados e link chegam no cliente (RLS + rota do Meet). */
export default async function MemberEventPage({ params }: MemberEventPageProps) {
  const { event } = await params;
  return <MemberEventView eventSlug={decodeURIComponent(event)} />;
}
