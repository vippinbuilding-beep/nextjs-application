"use client";

import { CalendarDays, Eye, Film, MessagesSquare, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { CommunityChannelsEditor } from "@/components/community/community-channels-editor";
import { CreatorModuleHeader } from "@/components/creator/creator-module-header";
import { PayoutDetailsNotice } from "@/components/creator/payout-details-notice";
import { MemberAreaForm } from "@/components/member-area/member-area-form";
import { JobsBoardNotice } from "@/components/job-board/jobs-board-notice";
import { MemberAreaMembers } from "@/components/member-area/member-area-members";
import { MemberPlansEditor } from "@/components/member-area/member-plans-editor";
import { useAuth } from "@/components/providers/auth-provider";
import { liveSubscriptionsFromResponse } from "@/lib/member-area/unpublish";
import { buyerPreviewHref } from "@/lib/member-area/viewer-mode";
import { hasPayoutDetails } from "@/lib/profile/payout-details";
import { toast } from "@/lib/toast";
import { memberAreaHomePath } from "@vippin/core/domain/member-area";
import type { MemberArea, MemberPlan } from "@vippin/core/models/member-area";
import { memberAreaRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { ScreenLoading } from "@vippin/ui/screen-loading";

export function CreatorMemberAreaPanel() {
  const { user } = useAuth();
  const creatorId = user?.id;
  const [area, setArea] = useState<MemberArea | null | undefined>(undefined);
  const [plans, setPlans] = useState<MemberPlan[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  /** Assinantes que perdem a assinatura ao tirar do ar (null = ainda não perguntou). */
  const [unpublishSubscribers, setUnpublishSubscribers] = useState<number | null>(null);

  const loadPlans = useCallback(async (areaId: string) => {
    setPlans(await memberAreaRepository.listPlans(areaId));
  }, []);

  useEffect(() => {
    if (!creatorId) return;
    let cancelled = false;
    (async () => {
      try {
        const found = await memberAreaRepository.getByCreator(creatorId);
        if (cancelled) return;
        if (found) await loadPlans(found.id);
        if (!cancelled) setArea(found);
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Não foi possível carregar a área de membros."
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [creatorId, loadPlans]);

  if (loadError) {
    return (
      <p className="text-destructive" role="alert">
        {loadError}
      </p>
    );
  }
  if (!user || area === undefined) return <ScreenLoading />;

  const hasActivePlan = plans.some((plan) => plan.isActive);
  const isPublished = area?.status === "active";

  async function toggleStatus() {
    if (!area) return;
    if (!isPublished && !hasActivePlan) {
      toast.error("Crie pelo menos um plano antes de publicar.");
      return;
    }
    if (!isPublished && !hasPayoutDetails(user)) {
      toast.error("Complete seus dados para receber antes de publicar.");
      return;
    }
    setStatusBusy(true);
    try {
      // Tirar do ar cancela as assinaturas (D16): com assinantes, confirma antes.
      if (isPublished && unpublishSubscribers === null) {
        const response = await fetch("/api/member-area/status");
        const count = liveSubscriptionsFromResponse(
          response.ok,
          await response.json().catch(() => null)
        );
        // Sem a contagem não dá para confirmar: nunca trata a falha como zero.
        if (count === null) {
          toast.error("Não foi possível conferir as assinaturas. Tente de novo.");
          return;
        }
        if (count > 0) {
          setUnpublishSubscribers(count);
          return;
        }
      }
      const next = isPublished ? "draft" : "active";
      const { cancelPending, inBackground } = await memberAreaRepository.setStatus(area.id, next);
      setArea({ ...area, status: next });
      setUnpublishSubscribers(null);
      if (inBackground) {
        toast.success("Área fora do ar. As assinaturas estão sendo canceladas; os assinantes serão avisados.");
      } else if (cancelPending) {
        toast.error(
          "Área fora do ar. Não conseguimos cancelar todas as assinaturas agora; tentaremos de novo automaticamente."
        );
      } else {
        toast.success(
          next === "active"
            ? "Área publicada."
            : unpublishSubscribers
              ? "Área fora do ar. As assinaturas foram canceladas."
              : "Área fora do ar."
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível mudar o status.");
    } finally {
      setStatusBusy(false);
    }
  }

  if (!area && !creating) {
    return (
      <div className="flex flex-col gap-10">
        <CreatorModuleHeader
          title="Área de membros"
          description="Uma comunidade só para quem participa, com planos mensais, eventos ao vivo e vídeos."
        />
        <div className="flex max-w-xl flex-col items-start gap-5">
          <span className="bg-secondary text-secondary-foreground flex size-14 items-center justify-center rounded-2xl">
            <Users className="size-6" aria-hidden />
          </span>
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-semibold">Abra sua área de membros</h2>
            <p className="text-muted-foreground text-lg">
              Comece com nome, capa e regras. Depois crie os planos e adicione as primeiras
              pessoas.
            </p>
          </div>
          <Button size="lg" onClick={() => setCreating(true)}>
            Criar área de membros
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-16">
      <CreatorModuleHeader
        // Many actions beside a long name squeezed it into three lines: stack them.
        className="sm:flex-col sm:items-start sm:justify-start"
        title={area?.name ?? "Nova área de membros"}
        description={
          area
            ? isPublished
              ? (
                  <span className="inline-flex items-center gap-2">
                    <span aria-hidden className="bg-success size-2.5 rounded-full" />
                    Publicada
                  </span>
                )
              : "Rascunho: só você vê. Publique quando tiver pelo menos um plano."
            : "Comece pelo nome. Você pode mudar tudo depois."
        }
      >
        {area && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/painel/membros/eventos">
                <CalendarDays className="size-4" />
                Eventos
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/painel/membros/videos">
                <Film className="size-4" />
                Vídeos
              </Link>
            </Button>
            {user.slug && (
              <Button asChild variant="outline">
                <Link href={memberAreaHomePath(user.slug)}>
                  <MessagesSquare className="size-4" />
                  Abrir comunidade
                </Link>
              </Button>
            )}
            {user.slug && (
              <Button asChild variant="outline">
                <Link href={buyerPreviewHref(user.slug)}>
                  <Eye className="size-4" />
                  Ver como comprador
                </Link>
              </Button>
            )}
            {!isPublished && (
              <Button variant="secondary" onClick={() => void toggleStatus()} disabled={statusBusy}>
                Publicar área
              </Button>
            )}
          </div>
        )}
      </CreatorModuleHeader>

      {area && !hasPayoutDetails(user) && <PayoutDetailsNotice action="vender assinaturas" />}

      <MemberAreaForm
        key={area?.id ?? "new"}
        creatorId={user.id}
        area={area ?? null}
        onSaved={(saved) => {
          setArea(saved);
          setCreating(false);
        }}
      />

      {area && (
        <>
          <MemberPlansEditor
            areaId={area.id}
            plans={plans}
            onChange={() => loadPlans(area.id)}
          />
          <CommunityChannelsEditor areaId={area.id} plans={plans} />
          <MemberAreaMembers plans={plans} />
          <JobsBoardNotice areaId={area.id} creatorSlug={user.slug} />
          {isPublished && (
            // Destructive action lives at the end of the page, as plain red text.
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pb-4">
              {unpublishSubscribers !== null ? (
                <>
                  <button
                    type="button"
                    onClick={() => void toggleStatus()}
                    disabled={statusBusy}
                    className="text-destructive focus-visible:ring-ring/30 rounded-md text-base font-semibold outline-none hover:underline focus-visible:ring-4 disabled:opacity-60"
                  >
                    {`Tirar do ar e cancelar ${unpublishSubscribers === 1 ? "1 assinatura" : `${unpublishSubscribers} assinaturas`}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnpublishSubscribers(null)}
                    disabled={statusBusy}
                    className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/30 rounded-md text-base font-medium outline-none transition-colors focus-visible:ring-4"
                  >
                    Manter no ar
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void toggleStatus()}
                  disabled={statusBusy}
                  className="text-destructive focus-visible:ring-ring/30 rounded-md text-base font-medium outline-none hover:underline focus-visible:ring-4 disabled:opacity-60"
                >
                  Tirar do ar
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
