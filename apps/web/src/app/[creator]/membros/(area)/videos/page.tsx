import type { Metadata } from "next";

import { MemberRecordingsList } from "@/components/recordings/member-recordings-list";

export const metadata: Metadata = {
  title: "Vídeos",
  robots: { index: false, follow: false },
};

export default function MemberRecordingsPage() {
  return <MemberRecordingsList />;
}
