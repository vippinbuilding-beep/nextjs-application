"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { CreatorModuleHeader } from "@/components/creator/creator-module-header";
import { MyMembershipsList } from "@/components/member-area/my-memberships-list";
import { BackButton } from "@/components/navigation/back-button";
import { useAuth } from "@/components/providers/auth-provider";
import { useLoginRedirect } from "@/hooks/use-login-redirect";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { PageHeader, PageShell } from "@vippin/ui/page-shell";
import { ScreenLoading } from "@vippin/ui/screen-loading";
import { isCreator } from "@/lib/user-role";

export default function MyMembershipsPage() {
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
          title="Minhas áreas de membros"
          description="As comunidades de outros criadores de que você participa."
        />
        <MyMembershipsList userId={user.id} />
      </div>
    );
  }

  return (
    <LayoutBackground element="main" className="flex min-h-svh flex-col">
      <PageShell>
        <PageHeader
          title="Minhas áreas de membros"
          description="As comunidades de que você participa."
          actions={<BackButton fallback="/" />}
        />
        <MyMembershipsList userId={user.id} />
      </PageShell>
    </LayoutBackground>
  );
}
