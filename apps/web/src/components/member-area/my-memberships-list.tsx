"use client";

import { MoreHorizontal } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { areaInitials } from "@/lib/member-area/look";
import {
  formatMembershipCreator,
  formatMembershipPlan,
  getMembershipCardHref,
  getMembershipResubscribeHref,
  getMembershipStatusDisplay,
  getSubscriptionDialogDetails,
} from "@/lib/member-area/my-memberships";
import { getMemberAreaCoverUrl, getMemberAreaLogoUrl } from "@/lib/supabase/storage";
import type { MyMembership } from "@vippin/core/models/member-area";
import { memberAreaRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@vippin/ui/dialog";
import { cn } from "@vippin/ui/lib/utils";

interface MyMembershipsListProps {
  userId: string;
}

/** Member areas the user belongs to, rendered as a clean 16:9 cover grid. */
export function MyMembershipsList({ userId }: MyMembershipsListProps) {
  const [items, setItems] = useState<MyMembership[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const load = useCallback(
    (isCancelled: () => boolean = () => false) => {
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

  const selectedItem = selectedId
    ? (items?.find((item) => item.id === selectedId) ?? null)
    : null;

  useEffect(() => {
    if (detailsOpen && items !== null && !selectedItem?.subscription) {
      setDetailsOpen(false);
    }
  }, [detailsOpen, items, selectedItem]);

  if (error) {
    return (
      <p className="text-destructive text-base" role="alert">
        {error}
      </p>
    );
  }

  if (items === null) {
    return (
      <ul
        className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17.5rem),1fr))] gap-x-8 gap-y-10"
        aria-hidden
      >
        {[0, 1, 2].map((index) => (
          <li key={index} className="flex flex-col gap-3.5">
            <span className="bg-muted block aspect-video w-full animate-pulse rounded-2xl" />
            <span className="flex flex-col gap-2">
              <span className="bg-muted block h-5 w-2/3 animate-pulse rounded-full" />
              <span className="bg-muted block h-4 w-1/2 animate-pulse rounded-full" />
            </span>
          </li>
        ))}
      </ul>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-start gap-5 py-2">
        <p className="text-muted-foreground max-w-[50ch] text-lg">
          Você ainda não participa de nenhuma área de membros.
        </p>
        <Button asChild>
          <Link href="/explore">Explorar áreas</Link>
        </Button>
      </div>
    );
  }

  return (
    <>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17.5rem),1fr))] gap-x-8 gap-y-10">
        {items.map((item) => {
          const status = getMembershipStatusDisplay(item);
          const creatorLabel = formatMembershipCreator(item.area.name, item.area.creatorName);
          const planLabel = formatMembershipPlan(item.planName);
          const cardHref = getMembershipCardHref(item.area.creatorSlug, status.accessExpired);
          const resubscribeHref = getMembershipResubscribeHref(item.area.creatorSlug);

          const cover = (
            <MembershipCover
              areaId={item.area.id}
              areaName={item.area.name}
              coverPath={item.area.coverPath}
              logoPath={item.area.logoPath}
              dimmed={status.accessExpired}
            />
          );

          return (
            <li key={item.id} className="flex min-w-0 flex-col gap-3.5">
              {cardHref ? (
                <Link
                  href={cardHref}
                  tabIndex={-1}
                  aria-hidden="true"
                  className={cn(
                    "block rounded-2xl outline-none",
                    !status.accessExpired && "interactive-lift"
                  )}
                >
                  {cover}
                </Link>
              ) : (
                cover
              )}

              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  {cardHref ? (
                    <Link
                      href={cardHref}
                      className="text-foreground line-clamp-2 min-w-0 flex-1 rounded-md text-lg font-semibold leading-snug outline-none hover:underline focus-visible:ring-4 focus-visible:ring-ring/30"
                    >
                      {item.area.name}
                    </Link>
                  ) : (
                    <span className="text-foreground line-clamp-2 min-w-0 flex-1 text-lg font-semibold leading-snug">
                      {item.area.name}
                    </span>
                  )}

                  {item.subscription && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setDetailsOpen(true);
                      }}
                      aria-label={`Detalhes da assinatura de ${item.area.name}`}
                      title="Detalhes da assinatura"
                      className="interactive-press text-muted-foreground hover:bg-accent hover:text-foreground -mt-1 -mr-1.5 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30"
                    >
                      <MoreHorizontal className="size-4" aria-hidden />
                    </button>
                  )}
                </div>

                {(creatorLabel || planLabel) && (
                  <div className="text-muted-foreground flex min-w-0 items-baseline gap-x-3 text-sm">
                    {creatorLabel && <span className="min-w-0 truncate">{creatorLabel}</span>}
                    {planLabel && (
                      <span className={cn("truncate", creatorLabel && "shrink-0")}>
                        {planLabel}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                  <span
                    className={cn(
                      "font-medium",
                      status.tone === "pending" && "text-destructive",
                      status.tone === "active" && "text-foreground",
                      status.tone === "muted" && "text-muted-foreground"
                    )}
                  >
                    {status.label}
                  </span>
                  {status.dateText && (
                    <span className="text-muted-foreground">{status.dateText}</span>
                  )}
                </div>

                {status.accessExpired && resubscribeHref && (
                  <div className="pt-2">
                    <Button asChild size="sm">
                      <Link href={resubscribeHref}>Assinar de novo</Link>
                    </Button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <SubscriptionDetailsDialog
        item={selectedItem}
        open={detailsOpen && Boolean(selectedItem?.subscription)}
        onOpenChange={setDetailsOpen}
        onChanged={() => load()}
      />
    </>
  );
}

/** 16:9 area cover, falling back to a muted surface with the area logo or large initials. */
function MembershipCover({
  areaId,
  areaName,
  coverPath,
  logoPath,
  dimmed,
}: {
  areaId: string;
  areaName: string;
  coverPath?: string;
  logoPath?: string;
  dimmed: boolean;
}) {
  const coverSrc = coverPath ? getMemberAreaCoverUrl(areaId, coverPath) : null;
  const logoSrc = !coverSrc && logoPath ? getMemberAreaLogoUrl(areaId, logoPath) : null;
  const initials = areaInitials(areaName);

  return (
    <span
      className={cn(
        "bg-muted relative block aspect-video w-full overflow-hidden rounded-2xl transition-opacity duration-200",
        dimmed && "opacity-50"
      )}
    >
      {coverSrc ? (
        <Image
          src={coverSrc}
          alt={areaName}
          fill
          sizes="(min-width: 1024px) 360px, (min-width: 640px) 45vw, 100vw"
          className="object-cover"
        />
      ) : logoSrc ? (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="relative block size-20 overflow-hidden rounded-2xl">
            <Image
              src={logoSrc}
              alt=""
              fill
              sizes="80px"
              className="object-cover"
            />
          </span>
        </span>
      ) : (
        <span
          aria-hidden
          className="text-foreground/45 absolute inset-0 flex select-none items-center justify-center text-5xl font-semibold tracking-tight"
        >
          {initials}
        </span>
      )}
    </span>
  );
}

async function postForJson<T>(url: string, fallback: string): Promise<T> {
  const response = await fetch(url, { method: "POST" });
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.error ?? fallback);
  return body;
}

/** Modal showing full billing details, AbacatePay notice, and subscription actions. */
function SubscriptionDetailsDialog({
  item,
  open,
  onOpenChange,
  onChanged,
}: {
  item: MyMembership | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<"portal" | "cancel" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const confirmTimer = useRef<number | null>(null);
  const activeSubscriptionIdRef = useRef<string | null>(null);
  const lastRenderedItemRef = useRef<MyMembership | null>(null);

  if (item?.subscription) {
    lastRenderedItemRef.current = item;
  }

  const displayItem = item?.subscription ? item : lastRenderedItemRef.current;
  const subscription = displayItem?.subscription;
  activeSubscriptionIdRef.current = subscription?.id ?? null;

  const clearConfirmTimer = useCallback(() => {
    if (confirmTimer.current !== null) {
      window.clearTimeout(confirmTimer.current);
      confirmTimer.current = null;
    }
  }, []);

  useEffect(() => clearConfirmTimer, [clearConfirmTimer]);

  useEffect(() => {
    clearConfirmTimer();
    setConfirming(false);
    setActionError(null);
    setBusy(null);
  }, [open, displayItem?.id, clearConfirmTimer]);

  if (!displayItem || !subscription) {
    return null;
  }

  const status = getMembershipStatusDisplay(displayItem);
  const details = getSubscriptionDialogDetails(subscription, displayItem.activeUntil);
  const creatorLabel = formatMembershipCreator(displayItem.area.name, displayItem.area.creatorName);
  const planLabel = formatMembershipPlan(displayItem.planName);
  const resubscribeHref = getMembershipResubscribeHref(displayItem.area.creatorSlug);

  async function openPortal() {
    if (!subscription || busy) return;
    const targetId = subscription.id;
    setBusy("portal");
    setActionError(null);
    try {
      const { url } = await postForJson<{ url: string }>(
        `/api/member-subscriptions/${targetId}/portal`,
        "Não foi possível abrir a página de pagamento."
      );
      if (activeSubscriptionIdRef.current !== targetId) return;
      window.location.assign(url);
    } catch (err) {
      if (activeSubscriptionIdRef.current !== targetId) return;
      setActionError(
        err instanceof Error ? err.message : "Não foi possível abrir a página de pagamento."
      );
      setBusy(null);
    }
  }

  async function cancelSubscription() {
    if (!subscription || busy) return;
    if (!confirming) {
      setConfirming(true);
      clearConfirmTimer();
      confirmTimer.current = window.setTimeout(() => {
        setConfirming(false);
        confirmTimer.current = null;
      }, 5000);
      return;
    }
    const targetId = subscription.id;
    clearConfirmTimer();
    setBusy("cancel");
    setActionError(null);
    try {
      await postForJson(
        `/api/member-subscriptions/${targetId}/cancel`,
        "Não foi possível cancelar a assinatura."
      );
      await onChanged();
    } catch (err) {
      if (activeSubscriptionIdRef.current !== targetId) return;
      setActionError(
        err instanceof Error ? err.message : "Não foi possível cancelar a assinatura."
      );
    } finally {
      if (activeSubscriptionIdRef.current === targetId) {
        setBusy(null);
        setConfirming(false);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5">
        <DialogHeader>
          <DialogTitle>{displayItem.area.name}</DialogTitle>
          {creatorLabel || planLabel ? (
            <DialogDescription className="flex flex-wrap gap-x-3 gap-y-0.5">
              {creatorLabel && <span>{creatorLabel}</span>}
              {planLabel && <span>{planLabel}</span>}
            </DialogDescription>
          ) : (
            <DialogDescription className="sr-only">
              Detalhes da sua assinatura.
            </DialogDescription>
          )}
        </DialogHeader>

        <dl className="divide-border divide-y text-sm">
          <div className="flex items-baseline justify-between gap-4 py-3 first:pt-0">
            <dt className="text-muted-foreground">Situação</dt>
            <dd
              className={cn(
                "font-medium",
                status.tone === "pending" && "text-destructive",
                status.tone === "active" && "text-foreground",
                status.tone === "muted" && "text-muted-foreground"
              )}
            >
              {status.label}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 py-3">
            <dt className="text-muted-foreground">Valor</dt>
            <dd className="text-foreground font-medium">{details.priceLabel}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 py-3">
            <dt className="text-muted-foreground">Período</dt>
            <dd className="text-foreground font-medium">{details.intervalLabel}</dd>
          </div>
          {details.dateRow && (
            <div className="flex items-baseline justify-between gap-4 py-3">
              <dt className="text-muted-foreground">{details.dateRow.label}</dt>
              <dd className="text-foreground font-medium">{details.dateRow.value}</dd>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-4 py-3 last:pb-0">
            <dt className="text-muted-foreground">Forma de pagamento</dt>
            <dd className="text-foreground font-medium">{details.paymentMethodLabel}</dd>
          </div>
        </dl>

        {details.failureNotice && (
          <p className="text-destructive text-sm leading-relaxed">{details.failureNotice}</p>
        )}

        {confirming && (
          <p className="text-foreground text-sm leading-relaxed" role="status">
            {details.cancelAccessUntilLabel
              ? `Não haverá novas cobranças. Seu acesso continua até ${details.cancelAccessUntilLabel}.`
              : "Não haverá novas cobranças."}
          </p>
        )}

        {details.canManagePayment && !confirming && (
          <p className="text-muted-foreground text-balance text-sm leading-relaxed">
            Trocar o cartão e pedir reembolso (até 7 dias depois da cobrança) são feitos na página
            segura da AbacatePay.
          </p>
        )}

        {actionError && (
          <p className="text-destructive text-sm" role="alert">
            {actionError}
          </p>
        )}

        {(details.canManagePayment || (details.canResubscribe && resubscribeHref)) && (
          <DialogFooter className="pt-1">
            {details.canResubscribe && resubscribeHref ? (
              <>
                {details.canManagePayment && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void openPortal()}
                    disabled={busy !== null}
                  >
                    {busy === "portal" ? "Abrindo..." : details.portalActionLabel}
                  </Button>
                )}
                <Button asChild>
                  <Link href={resubscribeHref}>Assinar de novo</Link>
                </Button>
              </>
            ) : (
              <>
                {details.canCancel && (
                  <Button
                    type="button"
                    variant={confirming ? "destructive" : "ghost"}
                    onClick={() => void cancelSubscription()}
                    disabled={busy !== null}
                  >
                    {busy === "cancel"
                      ? "Cancelando..."
                      : confirming
                        ? "Confirmar cancelamento"
                        : "Cancelar assinatura"}
                  </Button>
                )}
                {details.canManagePayment && (
                  <Button
                    type="button"
                    onClick={() => void openPortal()}
                    disabled={busy !== null}
                  >
                    {busy === "portal" ? "Abrindo..." : details.portalActionLabel}
                  </Button>
                )}
              </>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
