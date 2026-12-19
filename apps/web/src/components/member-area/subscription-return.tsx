"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useAuth } from "@/components/providers/auth-provider";
import { buildLoginUrl } from "@/lib/auth/login-url";
import { memberAreaHomePath } from "@vippin/core/domain/member-area";
import { Button } from "@vippin/ui/button";
import { PageHeader } from "@vippin/ui/page-shell";

interface SubscriptionReturnProps {
  subscriptionId: string;
  creatorSlug: string;
}

type View = "checking" | "active" | "failed" | "slow" | "error";

const POLL_INTERVAL_MS = 2000;
/** Depois disso, consulta mais devagar e mostra que está demorando. */
const SLOW_AFTER_MS = 60_000;
const SLOW_POLL_INTERVAL_MS = 10_000;
/** Para de consultar (o aviso por notificação continua valendo). */
const GIVE_UP_AFTER_MS = 5 * 60_000;
/** Checkout encerrado sem pagamento: só conclui depois disso (a AbacatePay pode demorar a mostrar o pagamento). */
const EXPIRED_AFTER_MS = 30_000;

/**
 * Consulta o status até a assinatura ficar ativa. O `completionUrl` da
 * AbacatePay não prova pagamento: quem confirma é o servidor.
 */
export function SubscriptionReturn({ subscriptionId, creatorSlug }: SubscriptionReturnProps) {
  const { user, loading } = useAuth();
  const [view, setView] = useState<View>("checking");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();

    async function poll() {
      try {
        const response = await fetch(`/api/member-subscriptions/${subscriptionId}/status`, {
          cache: "no-store",
        });
        const body = (await response.json().catch(() => null)) as
          | { status?: string; error?: string }
          | null;
        if (cancelled) return;
        if (!response.ok) {
          setMessage(body?.error ?? "Não foi possível consultar sua assinatura.");
          setView("error");
          return;
        }
        if (body?.status === "ativa" || body?.status === "inadimplente") {
          setView("active");
          return;
        }
        const elapsed = Date.now() - startedAt;
        if (body?.status === "cancelada" || (body?.status === "expirada" && elapsed > EXPIRED_AFTER_MS)) {
          setView("failed");
          return;
        }
        if (elapsed > SLOW_AFTER_MS) setView("slow");
      } catch {
        if (cancelled) return;
      }
      const elapsed = Date.now() - startedAt;
      if (elapsed > GIVE_UP_AFTER_MS) return;
      timer = setTimeout(poll, elapsed > SLOW_AFTER_MS ? SLOW_POLL_INTERVAL_MS : POLL_INTERVAL_MS);
    }

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [loading, user, subscriptionId]);

  const areaPath = `/@${creatorSlug}/membros`;

  if (!loading && !user) {
    return (
      <PageHeader
        title="Entre para ver sua assinatura"
        actions={
          <Button asChild size="lg">
            <Link href={buildLoginUrl({ next: `${areaPath}/assinatura/${subscriptionId}` })}>
              Entrar
            </Link>
          </Button>
        }
      />
    );
  }

  if (view === "active") {
    return (
      <PageHeader
        title="Assinatura confirmada"
        description="Seu acesso à área de membros está liberado. A renovação é automática; você pode cancelar quando quiser em Minhas áreas de membros."
        actions={
          <Button asChild size="lg">
            <Link href={memberAreaHomePath(creatorSlug)}>Entrar na área</Link>
          </Button>
        }
      />
    );
  }

  if (view === "failed" || view === "error") {
    return (
      <PageHeader
        title="Não foi possível confirmar"
        description={message ?? "Esta assinatura não foi concluída. Você pode tentar de novo."}
        actions={
          <Button asChild size="lg" variant="outline">
            <Link href={areaPath}>Voltar aos planos</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Confirmando seu pagamento"
        description={
          view === "slow"
            ? "Está demorando mais que o normal. Você pode sair desta página: avisamos por notificação quando confirmar."
            : "Isso leva alguns segundos. Não feche esta página."
        }
      />
      <span className="flex items-center gap-3" role="status" aria-live="polite">
        <span className="bg-aurora size-2.5 animate-pulse rounded-full" aria-hidden />
        <span className="text-muted-foreground text-sm">Aguardando a confirmação</span>
      </span>
      {view === "slow" && (
        <Button asChild variant="outline" className="w-fit">
          <Link href={areaPath}>Voltar aos planos</Link>
        </Button>
      )}
    </div>
  );
}
