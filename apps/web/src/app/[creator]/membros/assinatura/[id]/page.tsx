import type { Metadata } from "next";

import { SubscriptionReturn } from "@/components/member-area/subscription-return";
import { PublicNavBar } from "@/components/navigation/public-nav-bar";
import { parseCreatorSlug } from "@/lib/public-page-data";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { PageShell } from "@vippin/ui/page-shell";

export const metadata: Metadata = {
  title: "Assinatura",
  robots: { index: false },
};

interface SubscriptionReturnPageProps {
  params: Promise<{ creator: string; id: string }>;
}

/** Volta do checkout da AbacatePay: acompanha a confirmação do pagamento. */
export default async function SubscriptionReturnPage({ params }: SubscriptionReturnPageProps) {
  const { creator, id } = await params;
  const slug = parseCreatorSlug(creator);

  return (
    <LayoutBackground element="main" className="flex min-h-svh flex-col">
      <PublicNavBar backFallback={`/@${slug}/membros`} sticky={false} />
      <PageShell width="narrow">
        <SubscriptionReturn subscriptionId={id} creatorSlug={slug} />
      </PageShell>
    </LayoutBackground>
  );
}
