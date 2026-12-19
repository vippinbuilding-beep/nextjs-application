import { memberAreaHomePath, memberAreaPublicPath } from "@vippin/core/domain/member-area";
import {
  BILLING_INTERVAL_LABELS,
  gracePeriodEnd,
  membershipPaymentText,
} from "@vippin/core/domain/member-subscription";
import { formatBRL } from "@vippin/core/domain/money";
import type { MyMembership, MyMembershipSubscription } from "@vippin/core/models/member-area";

const DAY_MS = 24 * 60 * 60 * 1000;
const SHORT_DATE_WINDOW_DAYS = 300;
const SAO_PAULO_TIME_ZONE = "America/Sao_Paulo";

const SHORT_DATE_FORMAT: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "2-digit",
  timeZone: SAO_PAULO_TIME_ZONE,
};

const FULL_DATE_FORMAT: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: SAO_PAULO_TIME_ZONE,
};

function normalizeLabel(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}

/**
 * Returns the creator name to show under the area title, or null when it is
 * empty or repeats the area name.
 */
export function formatMembershipCreator(areaName: string, creatorName: string): string | null {
  const trimmed = creatorName.trim();
  if (!trimmed) return null;
  if (normalizeLabel(areaName) === normalizeLabel(trimmed)) return null;
  return trimmed;
}

/**
 * Formats the plan name without duplicating the "Plano" prefix
 * (e.g. "Plano Teste" stays "Plano Teste"; "VIP" becomes "Plano VIP").
 */
export function formatMembershipPlan(planName: string): string | null {
  const trimmed = planName.trim();
  if (!trimmed) return null;
  if (/^plano\b/i.test(trimmed)) return trimmed;
  return `Plano ${trimmed}`;
}

/** Short pt-BR date for cards: `dd/mm` within ~10 months, `dd/mm/yyyy` otherwise. */
export function formatMembershipShortDate(date: Date, now: Date = new Date()): string {
  const options =
    Math.abs(date.getTime() - now.getTime()) < SHORT_DATE_WINDOW_DAYS * DAY_MS
      ? SHORT_DATE_FORMAT
      : FULL_DATE_FORMAT;
  return date.toLocaleDateString("pt-BR", options);
}

/** Full pt-BR date (`dd/mm/yyyy`) for the subscription details dialog. */
export function formatMembershipFullDate(date: Date): string {
  return date.toLocaleDateString("pt-BR", FULL_DATE_FORMAT);
}

export type MembershipStatusTone = "active" | "pending" | "muted";

export interface MembershipStatusDisplay {
  /** Short status label ("Ativa", "Cancelada", "Pagamento pendente", "Encerrada"). */
  label: string;
  /** Separate date phrase (never concatenated with "·"), or null when absent. */
  dateText: string | null;
  tone: MembershipStatusTone;
  /** True when the membership/subscription ended and access is no longer active. */
  accessExpired: boolean;
}

/** Builds the two-part status row (status + date) and expired-access flag for a membership card. */
export function getMembershipStatusDisplay(
  membership: Pick<MyMembership, "status" | "activeUntil" | "subscription">,
  now: Date = new Date()
): MembershipStatusDisplay {
  const sub = membership.subscription;

  if (sub) {
    if (sub.status === "ativa") {
      return {
        label: "Ativa",
        dateText: sub.currentPeriodEnd
          ? `Renova em ${formatMembershipShortDate(sub.currentPeriodEnd, now)}`
          : null,
        tone: "active",
        accessExpired: false,
      };
    }

    if (sub.status === "inadimplente" || sub.status === "pendente") {
      const graceEnd = sub.currentPeriodEnd ? gracePeriodEnd(sub.currentPeriodEnd) : undefined;
      const accessEnd =
        sub.status === "inadimplente" ? (graceEnd ?? membership.activeUntil) : membership.activeUntil;
      const expired = Boolean(accessEnd && accessEnd.getTime() <= now.getTime());
      return {
        label: "Pagamento pendente",
        dateText: accessEnd
          ? expired
            ? `Acesso encerrado em ${formatMembershipShortDate(accessEnd, now)}`
            : `Acesso até ${formatMembershipShortDate(accessEnd, now)}`
          : null,
        tone: "pending",
        accessExpired: expired,
      };
    }

    const accessEnd = membership.activeUntil ?? sub.currentPeriodEnd;
    const isExpiredStatus = sub.status === "expirada" || membership.status === "expirada";
    const expired = isExpiredStatus || !accessEnd || accessEnd.getTime() <= now.getTime();
    return {
      label: isExpiredStatus ? "Encerrada" : "Cancelada",
      dateText: accessEnd
        ? expired
          ? `Acesso encerrado em ${formatMembershipShortDate(accessEnd, now)}`
          : `Acesso até ${formatMembershipShortDate(accessEnd, now)}`
        : expired
          ? "Acesso encerrado"
          : null,
      tone: "muted",
      accessExpired: expired,
    };
  }

  if (membership.status === "ativa") {
    if (!membership.activeUntil) {
      return { label: "Ativa", dateText: null, tone: "active", accessExpired: false };
    }
    const expired = membership.activeUntil.getTime() <= now.getTime();
    if (expired) {
      return {
        label: "Encerrada",
        dateText: `Acesso encerrado em ${formatMembershipShortDate(membership.activeUntil, now)}`,
        tone: "muted",
        accessExpired: true,
      };
    }
    return {
      label: "Ativa",
      dateText: `Acesso até ${formatMembershipShortDate(membership.activeUntil, now)}`,
      tone: "active",
      accessExpired: false,
    };
  }

  if (membership.status === "inadimplente") {
    const accessEnd = membership.activeUntil;
    const expired = Boolean(accessEnd && accessEnd.getTime() <= now.getTime());
    return {
      label: "Pagamento pendente",
      dateText: accessEnd
        ? expired
          ? `Acesso encerrado em ${formatMembershipShortDate(accessEnd, now)}`
          : `Acesso até ${formatMembershipShortDate(accessEnd, now)}`
        : null,
      tone: "pending",
      accessExpired: expired,
    };
  }

  const accessEnd = membership.activeUntil;
  const isExpiredStatus = membership.status === "expirada";
  const expired = isExpiredStatus || !accessEnd || accessEnd.getTime() <= now.getTime();
  return {
    label: isExpiredStatus ? "Encerrada" : "Cancelada",
    dateText: accessEnd
      ? expired
        ? `Acesso encerrado em ${formatMembershipShortDate(accessEnd, now)}`
        : `Acesso até ${formatMembershipShortDate(accessEnd, now)}`
      : expired
        ? "Acesso encerrado"
        : null,
    tone: "muted",
    accessExpired: expired,
  };
}

function cleanCreatorSlug(creatorSlug: string | undefined): string | null {
  const cleaned = creatorSlug?.trim().replace(/^@/, "");
  return cleaned ? cleaned : null;
}

/** Destination for the card cover and title: area home while active, public page if expired. */
export function getMembershipCardHref(
  creatorSlug: string | undefined,
  accessExpired: boolean
): string | null {
  const slug = cleanCreatorSlug(creatorSlug);
  if (!slug) return null;
  return accessExpired ? memberAreaPublicPath(slug) : memberAreaHomePath(slug);
}

/** Public area URL for resubscribing after cancellation. */
export function getMembershipResubscribeHref(creatorSlug: string | undefined): string | null {
  const slug = cleanCreatorSlug(creatorSlug);
  if (!slug) return null;
  return memberAreaPublicPath(slug);
}

export interface SubscriptionDialogDetails {
  priceLabel: string;
  intervalLabel: string;
  dateRow: { label: string; value: string } | null;
  paymentMethodLabel: string;
  portalActionLabel: string;
  failureNotice: string | null;
  canManagePayment: boolean;
  canCancel: boolean;
  canResubscribe: boolean;
  cancelAccessUntilLabel: string | null;
}

/** Prepares all formatted details and capabilities for the subscription details dialog. */
export function getSubscriptionDialogDetails(
  subscription: MyMembershipSubscription,
  accessUntil: Date | undefined,
  now: Date = new Date()
): SubscriptionDialogDetails {
  const periodEnd = subscription.currentPeriodEnd;
  const graceEnd = periodEnd ? gracePeriodEnd(periodEnd) : undefined;
  const graceEndLabel = graceEnd ? formatMembershipFullDate(graceEnd) : undefined;
  const payment = membershipPaymentText(subscription, graceEndLabel);

  const priceLabel = `${formatBRL(subscription.amountCents)} ${
    subscription.interval === "year" ? "por ano" : "por mês"
  }`;
  const intervalLabel = BILLING_INTERVAL_LABELS[subscription.interval];

  let dateRow: { label: string; value: string } | null = null;
  if (subscription.status === "ativa" && periodEnd) {
    dateRow = { label: "Próxima cobrança", value: formatMembershipFullDate(periodEnd) };
  } else if (subscription.status === "inadimplente" && (graceEnd || accessUntil)) {
    const end = graceEnd ?? accessUntil!;
    dateRow = { label: "Acesso garantido até", value: formatMembershipFullDate(end) };
  } else if (subscription.status === "cancelada" || subscription.status === "expirada") {
    const end = accessUntil ?? periodEnd;
    if (end) {
      const expired = subscription.status === "expirada" || end.getTime() <= now.getTime();
      dateRow = {
        label: expired ? "Acesso encerrado em" : "Acesso até",
        value: formatMembershipFullDate(end),
      };
    }
  }

  const live = subscription.status === "ativa" || subscription.status === "inadimplente";
  const cancelEnd =
    subscription.status === "inadimplente"
      ? (graceEnd ?? periodEnd ?? accessUntil)
      : (periodEnd ?? accessUntil);

  return {
    priceLabel,
    intervalLabel,
    dateRow,
    paymentMethodLabel: payment.label ?? "Cartão",
    portalActionLabel: payment.action,
    failureNotice: subscription.status === "inadimplente" ? payment.failure : null,
    canManagePayment: live || subscription.status === "cancelada",
    canCancel: live,
    canResubscribe: subscription.status === "cancelada" || subscription.status === "expirada",
    cancelAccessUntilLabel: cancelEnd ? formatMembershipFullDate(cancelEnd) : null,
  };
}
