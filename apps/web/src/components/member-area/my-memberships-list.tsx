"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { MemberAreaCover } from "@/components/member-area/member-area-cover";
import { communityPath } from "@vippin/core/domain/community";
import { BILLING_INTERVAL_LABELS, gracePeriodEnd } from "@vippin/core/domain/member-subscription";
import { formatBRL } from "@vippin/core/domain/money";
import type { MyMembership, MyMembershipSubscription } from "@vippin/core/models/member-area";
import { memberAreaRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";

interface MyMembershipsListProps {
  userId: string;
}

/** Áreas de membros de que o usuário participa, em grade (capa + nome). */
export function MyMembershipsList({ userId }: MyMembershipsListProps) {
  const [items, setItems] = useState<MyMembership[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    memberAreaRepository
      .listMyMemberships(userId)
      .then((result) => {
        if (!cancelled) setItems(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Não foi possível carregar suas áreas.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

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
            {item.subscription && <SubscriptionSummary subscription={item.subscription} />}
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

/** Assinatura que mantém o acesso: valor, próximo passo e cartão. */
function SubscriptionSummary({ subscription }: { subscription: MyMembershipSubscription }) {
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
        periodEnd && <p className="text-muted-foreground">Cancelada. Acesso até {periodEnd}.</p>
      ) : (
        periodEnd && <p className="text-muted-foreground">Próxima cobrança em {periodEnd}.</p>
      )}
      {subscription.cardBrand && subscription.cardLastFour && (
        <p className="text-muted-foreground">
          {formatCardBrand(subscription.cardBrand)} final {subscription.cardLastFour}
        </p>
      )}
    </div>
  );
}
