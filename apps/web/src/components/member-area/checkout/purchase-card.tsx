import Link from "next/link";

import { MemberAreaCover } from "@/components/member-area/member-area-cover";
import { memberAreaHomePath } from "@vippin/core/domain/member-area";
import { formatBRL } from "@vippin/core/domain/money";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";

interface PurchaseCardProps {
  areaId: string;
  areaName: string;
  coverPath?: string | null;
  description: string | null;
  creatorSlug: string;
  lowestMonthlyCents: number | null;
  isDraft: boolean;
  isOwner: boolean;
  isMember: boolean;
  canResubscribe: boolean;
  canStartCheckout: boolean;
  resubscribeNotice?: string | null;
}

/**
 * Cartão lateral fixo da página pública da área de membros (desktop).
 * Capa de ponta a ponta, nome, resumo e a ação principal.
 */
export function PurchaseCard({
  areaId,
  areaName,
  coverPath,
  description,
  creatorSlug,
  lowestMonthlyCents,
  isDraft,
  isOwner,
  isMember,
  canResubscribe,
  canStartCheckout,
  resubscribeNotice,
}: PurchaseCardProps) {
  const summary = description
    ? description
        .split("\n")
        .map((line) => line.replace(/^[-•*]\s*/, "").trim())
        .filter(Boolean)
        .join(" ")
    : null;

  const showMemberShortcuts = isOwner || (isMember && !canResubscribe);

  return (
    <Card
      variant="surface"
      className="noir-glow gap-0 overflow-hidden rounded-2xl p-0 lg:sticky lg:top-8"
    >
      <MemberAreaCover
        areaId={areaId}
        coverPath={coverPath}
        alt={areaName}
        sizes="352px"
        className="rounded-none"
      />

      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-2xl font-semibold tracking-tight">{areaName}</h2>
          {summary && (
            <p className="mt-2 text-base leading-relaxed whitespace-pre-line break-words">
              {summary}
            </p>
          )}
        </div>

        <hr className="border-border" />

        {showMemberShortcuts ? (
          <div className="flex flex-col gap-2.5">
            <Button asChild size="lg" className="w-full">
              <Link href={memberAreaHomePath(creatorSlug)}>
                Entrar na área
              </Link>
            </Button>
          </div>
        ) : canResubscribe ? (
          <div className="flex flex-col gap-3">
            {resubscribeNotice && (
              <p className="text-muted-foreground text-sm leading-relaxed">
                {resubscribeNotice}
              </p>
            )}
            <div className="flex flex-col gap-2.5">
              {canStartCheckout && (
                <Button asChild size="lg" className="w-full">
                  <a href="#participar">Assinar de novo</a>
                </Button>
              )}
              <Button asChild size="lg" variant="outline" className="w-full">
                <Link href={memberAreaHomePath(creatorSlug)}>
                  Entrar na área
                </Link>
              </Button>
            </div>
          </div>
        ) : isDraft ? null : canStartCheckout && lowestMonthlyCents !== null ? (
          <Button asChild size="lg" className="w-full">
            <a href="#participar">
              Entrar por {formatBRL(lowestMonthlyCents)}/mês
            </a>
          </Button>
        ) : (
          <p className="text-muted-foreground text-sm">
            Nenhum plano disponível no momento.
          </p>
        )}
      </div>
    </Card>
  );
}
