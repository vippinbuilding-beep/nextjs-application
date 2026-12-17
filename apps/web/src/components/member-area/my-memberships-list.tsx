"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { MemberAreaCover } from "@/components/member-area/member-area-cover";
import { formatUnread } from "@/lib/community/format";
import { formatEventShortDay, formatEventTime } from "@/lib/member-events/format";
import { communityPath } from "@vippin/core/domain/community";
import { BILLING_INTERVAL_LABELS, gracePeriodEnd } from "@vippin/core/domain/member-subscription";
import { formatBRL } from "@vippin/core/domain/money";
import type {
  MemberAreaSummary,
  MyMembership,
  MyMembershipSubscription,
} from "@vippin/core/models/member-area";
import { memberAreaRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";

interface MyMembershipsListProps {
  userId: string;
}

/** Áreas de membros de que o usuário participa, em grade (capa + nome). */
export function MyMembershipsList({ userId }: MyMembershipsListProps) {
  const [items, setItems] = useState<MyMembership[] | null>(null);
  const [summaries, setSummaries] = useState<Map<string, MemberAreaSummary>>(() => new Map());
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    (isCancelled: () => boolean = () => false) => {
      // O resumo é um extra: se falhar, a lista aparece sem ele.
      memberAreaRepository
        .listMySummaries()
        .then((result) => {
          if (!isCancelled()) setSummaries(new Map(result.map((item) => [item.areaId, item])));
        })
        .catch(() => {});
      return memberAreaRepository
        .listMyMemberships(userId)
        .then((result) => {
          if (!isCancelled()) setItems(result);
        })
        .catch((err: unknown) => {
          if (!isCancelled()) {
            setError(err instanceof Error ? err.message : "Não foi possível carregar suas áreas.");
          }
        });
    },
    [userId]
  );

  useEffect(() => {
    let cancelled = false;
    void load(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [load]);

  if (error) {
    return (
      <p className="text-destructive" role="alert">
        {error}
      </p>
    );
  }

  if (items === null) {
    return (
      <ul className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
        {[0, 1, 2].map((index) => (
          <li key={index} className="flex flex-col gap-3">
            <span className="bg-muted block aspect-video animate-pulse rounded-3xl" />
            <span className="bg-muted block h-5 w-2/3 animate-pulse rounded-full" />
          </li>
        ))}
      </ul>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p className="text-muted-foreground text-lg">
          Você ainda não participa de nenhuma área de membros.
        </p>
        <Button asChild variant="outline">
          <Link href="/explore">Explorar criadores</Link>
        </Button>
      </div>
    );
  }

  return (
    <ul className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => {
        const summary = summaries.get(item.area.id);
        const href = item.area.creatorSlug
          ? communityPath(item.area.creatorSlug)
          : null;
        const content = (
          <>
            <MemberAreaCover
              areaId={item.area.id}
              coverPath={item.area.coverPath}
              sizes="(min-width: 1024px) 360px, (min-width: 640px) 45vw, 100vw"
            />
            <span className="flex min-w-0 flex-col gap-1 px-1">
              <span className="truncate text-lg font-semibold">{item.area.name}</span>
              <span className="text-muted-foreground truncate">
                {item.area.creatorName}
              </span>
              <span className="text-muted-foreground text-sm">Plano {item.planName}</span>
              {summary && summary.unreadCount > 0 && (
                <span className="text-sm font-medium">
                  {formatUnread(summary.unreadCount)}{" "}
                  {summary.unreadCount === 1 ? "mensagem nova" : "mensagens novas"}
                </span>
              )}
              {summary?.nextEventStartsAt && (
                <span className="text-muted-foreground text-sm">
                  Próximo evento: {formatEventShortDay(summary.nextEventStartsAt)},{" "}
                  {formatEventTime(summary.nextEventStartsAt)}
                </span>
              )}
            </span>
          </>
        );

        return (
          <li key={item.id}>
            {href ? (
              <Link
                href={href}
                className="interactive-lift flex flex-col gap-3 rounded-3xl outline-none focus-visible:ring-4 focus-visible:ring-ring/30"
              >
                {content}
              </Link>
            ) : (
              <div className="flex flex-col gap-3">{content}</div>
            )}
            {item.subscription && (
              <SubscriptionSummary
                subscription={item.subscription}
                accessUntil={item.activeUntil}
                resubscribeHref={item.area.creatorSlug ? `/@${item.area.creatorSlug}/membros` : undefined}
                onChanged={() => load()}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
};

function formatCardBrand(brand: string): string {
  return brand.charAt(0).toUpperCase() + brand.slice(1).toLowerCase();
}

async function postForJson<T>(url: string, fallback: string): Promise<T> {
  const response = await fetch(url, { method: "POST" });
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.error ?? fallback);
  return body;
}

/** Assinatura que mantém o acesso: valor, próximo passo, cartão e ações. */
function SubscriptionSummary({
  subscription,
  accessUntil,
  resubscribeHref,
  onChanged,
}: {
  subscription: MyMembershipSubscription;
  /** Até quando a membership dá acesso (inclui a carência de quem cancelou em atraso). */
  accessUntil?: Date;
  /** Página da área, para assinar de novo depois de cancelar. */
  resubscribeHref?: string;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<"portal" | "cancel" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const confirmTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    },
    []
  );

  const live = subscription.status === "ativa" || subscription.status === "inadimplente";
  const canManagePayment = live || subscription.status === "cancelada";

  async function openPortal() {
    if (busy) return;
    setBusy("portal");
    setActionError(null);
    try {
      const { url } = await postForJson<{ url: string }>(
        `/api/member-subscriptions/${subscription.id}/portal`,
        "Não foi possível abrir a página de pagamento."
      );
      window.location.assign(url);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Não foi possível abrir a página de pagamento.");
      setBusy(null);
    }
  }

  async function cancel() {
    if (busy) return;
    if (!confirming) {
      setConfirming(true);
      confirmTimer.current = window.setTimeout(() => setConfirming(false), 5000);
      return;
    }
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    setBusy("cancel");
    setActionError(null);
    try {
      await postForJson(
        `/api/member-subscriptions/${subscription.id}/cancel`,
        "Não foi possível cancelar a assinatura."
      );
      await onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Não foi possível cancelar a assinatura.");
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  const periodEnd = subscription.currentPeriodEnd?.toLocaleDateString("pt-BR", DATE_FORMAT);
  // Inadimplente mantém o acesso pela carência depois do fim do período.
  const graceEnd = subscription.currentPeriodEnd
    ? gracePeriodEnd(subscription.currentPeriodEnd).toLocaleDateString("pt-BR", DATE_FORMAT)
    : undefined;
  const price = `${formatBRL(subscription.amountCents)} ${subscription.interval === "year" ? "por ano" : "por mês"}`;

  return (
    <div className="mt-3 flex flex-col gap-1 px-1 text-sm">
      <p>
        <span className="font-medium">Assinatura {BILLING_INTERVAL_LABELS[subscription.interval].toLowerCase()}</span>
        <span className="text-muted-foreground"> de {price}</span>
      </p>
      {subscription.status === "inadimplente" ? (
        <p className="text-destructive">
          A última cobrança não passou. A AbacatePay vai tentar de novo
          {graceEnd ? `; seu acesso vale até ${graceEnd}` : ""}.
        </p>
      ) : subscription.status === "cancelada" ? (
        (accessUntil || periodEnd) && (
          <p className="text-muted-foreground">
            Cancelada. Acesso até {accessUntil?.toLocaleDateString("pt-BR", DATE_FORMAT) ?? periodEnd}.
          </p>
        )
      ) : (
        periodEnd && <p className="text-muted-foreground">Próxima cobrança em {periodEnd}.</p>
      )}
      {subscription.cardBrand && subscription.cardLastFour && (
        <p className="text-muted-foreground">
          {formatCardBrand(subscription.cardBrand)} final {subscription.cardLastFour}
        </p>
      )}
      {canManagePayment && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={subscription.status === "inadimplente" ? "default" : "outline"}
            onClick={() => void openPortal()}
            disabled={busy !== null}
          >
            {busy === "portal"
              ? "Abrindo..."
              : subscription.status === "inadimplente"
                ? "Trocar cartão"
                : "Gerenciar pagamento"}
          </Button>
          {subscription.status === "cancelada" && resubscribeHref && (
            <Button asChild size="sm" variant="secondary">
              <Link href={resubscribeHref}>Assinar de novo</Link>
            </Button>
          )}
          {live && (
            <Button
              type="button"
              size="sm"
              variant={confirming ? "destructive" : "ghost"}
              onClick={() => void cancel()}
              disabled={busy !== null}
            >
              {busy === "cancel" ? "Cancelando..." : confirming ? "Confirmar cancelamento" : "Cancelar assinatura"}
            </Button>
          )}
        </div>
      )}
      {confirming && (periodEnd || graceEnd) && (
        <p className="text-muted-foreground" role="status">
          Não haverá novas cobranças. Seu acesso continua até{" "}
          {subscription.status === "inadimplente" && graceEnd ? graceEnd : periodEnd}.
        </p>
      )}
      {canManagePayment && !confirming && (
        <p className="text-muted-foreground text-xs">
          Trocar o cartão e pedir reembolso (até 7 dias depois da cobrança) são feitos na página
          segura da AbacatePay.
        </p>
      )}
      {actionError && (
        <p className="text-destructive" role="alert">
          {actionError}
        </p>
      )}
    </div>
  );
}
