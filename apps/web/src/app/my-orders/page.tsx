"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { CreatorModuleHeader } from "@/components/creator/creator-module-header";
import { BackButton } from "@/components/navigation/back-button";
import { useAuth } from "@/components/providers/auth-provider";
import { PurchasedRecordingsList } from "@/components/recordings/purchased-recordings-list";
import { BuyerOrdersList } from "@/components/shipping/buyer-orders-list";
import { useLoginRedirect } from "@/hooks/use-login-redirect";
import { Card, CardContent } from "@vippin/ui/card";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { PageHeader, PageShell, Section } from "@vippin/ui/page-shell";
import { ScreenLoading } from "@vippin/ui/screen-loading";
import { isCreator } from "@/lib/user-role";

export default function MyOrdersPage() {
  const router = useRouter();
  const redirectToLogin = useLoginRedirect();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      redirectToLogin();
      return;
    }
    if (!user.onboardingCompleted) {
      router.replace("/onboarding");
    }
  }, [loading, user, router, redirectToLogin]);

  if (loading || !user) {
    return <ScreenLoading />;
  }

  // Creators see it inside the dashboard shell (CreatorDashboardGate).
  if (isCreator(user)) {
    return (
      <div className="flex flex-col gap-10">
        <CreatorModuleHeader
          title="Minhas compras"
          description="Produtos físicos e gravações que você comprou."
        />
        <Section title="Gravações">
          <Card>
            <CardContent>
              <PurchasedRecordingsList />
            </CardContent>
          </Card>
        </Section>
        <Section title="Produtos físicos">
          <Card>
            <CardContent>
              <BuyerOrdersList />
            </CardContent>
          </Card>
        </Section>
      </div>
    );
  }

  return (
    <LayoutBackground element="main" className="flex min-h-svh flex-col">
      <PageShell width="narrow">
        <PageHeader
          title="Minhas compras"
          description="Produtos físicos e gravações que você comprou."
          actions={<BackButton fallback="/" />}
        />
        <div className="flex flex-col gap-16">
          <Section title="Gravações">
            <PurchasedRecordingsList />
          </Section>
          <Section title="Produtos físicos">
            <BuyerOrdersList />
          </Section>
        </div>
      </PageShell>
    </LayoutBackground>
  );
}
