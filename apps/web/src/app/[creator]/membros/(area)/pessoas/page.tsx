import type { Metadata } from "next";

import { MemberDirectory } from "@/components/community/member-directory";

export const metadata: Metadata = {
  title: "Membros",
  robots: { index: false, follow: false },
};

export default function MemberDirectoryPage() {
  return <MemberDirectory />;
}
