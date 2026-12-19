import type { Metadata } from "next";

import { MemberAgendaView } from "@/components/member-events/member-agenda-view";

export const metadata: Metadata = {
  title: "Agenda",
  robots: { index: false, follow: false },
};

export default function MemberAgendaPage() {
  return <MemberAgendaView />;
}
