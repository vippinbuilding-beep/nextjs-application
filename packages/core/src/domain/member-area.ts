import type { Membership, MembershipStatus } from "../models/member-area";

/**
 * Limites da área de membros. Espelham as CHECK constraints de
 * `20261207_member_areas.sql`, `20261208_member_plans.sql` e
 * `20261209_memberships.sql` (o banco é a garantia; aqui é só UX).
 * Valores provisórios até a decisão D7 da issue #25.
 */
export const MEMBER_AREA_LIMITS = {
  name: { min: 2, max: 80 },
  descriptionMax: 2000,
  rulesMax: 4000,
  coverMaxBytes: 5 * 1024 * 1024,
} as const;

export const MEMBER_PLAN_LIMITS = {
  maxActivePlans: 5,
  name: { min: 2, max: 60 },
  benefitsMax: 2000,
  priceMinCents: 500,
  priceMaxCents: 100_000,
} as const;

export const MEMBER_AREA_COVER_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

/**
 * Entry page of the member area for whoever has access: the "Início" showcase
 * (`/@{creator}/membros/videos`). Every "Entrar" link points here.
 */
export function memberAreaHomePath(creatorSlug: string): string {
  return `/@${creatorSlug.replace(/^@/, "")}/membros/videos`;
}

/** Caminho público da área no perfil do criador. */
export function memberAreaPublicPath(creatorSlug: string): string {
  return `/@${creatorSlug}/membros`;
}

/**
 * Status que dão acesso à área (dentro do prazo). `inadimplente` continua
 * membro enquanto a AbacatePay tenta cobrar de novo. Espelha o filtro de
 * `private.has_membership_access` (`20261220_member_subscriptions.sql`).
 */
export const MEMBERSHIP_ACCESS_STATUSES = ["ativa", "inadimplente"] as const satisfies readonly MembershipStatus[];

export function membershipStatusGrantsAccess(status: MembershipStatus): boolean {
  return (MEMBERSHIP_ACCESS_STATUSES as readonly MembershipStatus[]).includes(status);
}

/**
 * Mesma regra de `private.has_membership_access` (sem o filtro de plano):
 * status com acesso e `active_until` nulo ou no futuro.
 */
export function isMembershipActive(
  membership: Pick<Membership, "status" | "activeUntil">,
  now: Date = new Date()
): boolean {
  if (!membershipStatusGrantsAccess(membership.status)) return false;
  if (!membership.activeUntil) return true;
  return membership.activeUntil.getTime() > now.getTime();
}

export function validateMemberAreaName(name: string): string | null {
  const length = name.trim().length;
  if (length < MEMBER_AREA_LIMITS.name.min) {
    return `O nome precisa ter pelo menos ${MEMBER_AREA_LIMITS.name.min} caracteres.`;
  }
  if (length > MEMBER_AREA_LIMITS.name.max) {
    return `O nome pode ter no máximo ${MEMBER_AREA_LIMITS.name.max} caracteres.`;
  }
  return null;
}

export function validateMemberPlanName(name: string): string | null {
  const length = name.trim().length;
  if (length < MEMBER_PLAN_LIMITS.name.min) {
    return `O nome do plano precisa ter pelo menos ${MEMBER_PLAN_LIMITS.name.min} caracteres.`;
  }
  if (length > MEMBER_PLAN_LIMITS.name.max) {
    return `O nome do plano pode ter no máximo ${MEMBER_PLAN_LIMITS.name.max} caracteres.`;
  }
  return null;
}

export function validateMemberPlanPrice(priceCents: number): string | null {
  if (
    !Number.isInteger(priceCents) ||
    priceCents < MEMBER_PLAN_LIMITS.priceMinCents ||
    priceCents > MEMBER_PLAN_LIMITS.priceMaxCents
  ) {
    return "Informe um preço mensal entre R$ 5,00 e R$ 1.000,00.";
  }
  return null;
}

/**
 * Plano anual: entre 10× e 12× a mensalidade (desconto de até 2 meses).
 * Espelha `member_plans_annual_price_range`.
 */
export const MEMBER_PLAN_ANNUAL_LIMITS = {
  minMonths: 10,
  maxMonths: 12,
} as const;

export function validateMemberPlanAnnualPrice(
  annualPriceCents: number,
  monthlyPriceCents: number
): string | null {
  const min = monthlyPriceCents * MEMBER_PLAN_ANNUAL_LIMITS.minMonths;
  const max = monthlyPriceCents * MEMBER_PLAN_ANNUAL_LIMITS.maxMonths;
  if (!Number.isInteger(annualPriceCents) || annualPriceCents < min || annualPriceCents > max) {
    return "O preço anual precisa ficar entre 10 e 12 mensalidades.";
  }
  return null;
}

/** Quanto o anual economiza em relação a 12 mensalidades, em % inteiro. */
export function annualSavingsPercent(annualPriceCents: number, monthlyPriceCents: number): number {
  const twelveMonths = monthlyPriceCents * 12;
  if (twelveMonths <= 0 || annualPriceCents >= twelveMonths) return 0;
  return Math.round(((twelveMonths - annualPriceCents) / twelveMonths) * 100);
}

export type MemberIdentifier =
  | { kind: "email"; value: string }
  | { kind: "slug"; value: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Interpreta o campo "e-mail ou @" do painel. `@fulano` (ou `fulano`) vira
 * slug; algo com `@` no meio vira e-mail. Retorna null se for inválido.
 */
export function parseMemberIdentifier(input: string): MemberIdentifier | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (EMAIL_PATTERN.test(trimmed)) {
    return { kind: "email", value: trimmed.toLowerCase() };
  }

  const slug = trimmed.replace(/^@/, "").toLowerCase();
  if (/^[a-z0-9][a-z0-9._-]{0,59}$/.test(slug)) {
    return { kind: "slug", value: slug };
  }
  return null;
}

const BUTTON_COLOR_PATTERN = /^#[0-9a-f]{6}$/;

/** Button color the creator picked: only `#rrggbb`, in lowercase; anything else is null. */
export function normalizeButtonColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const color = value.trim().toLowerCase();
  return BUTTON_COLOR_PATTERN.test(color) ? color : null;
}

/** WCAG relative luminance of a `#rrggbb` color. */
function luminance(hex: string): number {
  const channel = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/**
 * CSS variables that paint the area's buttons with the creator's color; the
 * text goes dark or white, whichever reads better. No color = default yellow.
 */
export function buttonColorStyle(
  value: string | null | undefined
): { "--primary": string; "--primary-foreground": string } | undefined {
  const color = normalizeButtonColor(value);
  if (!color) return undefined;
  const background = luminance(color);
  const onDark = 1.05 / (background + 0.05);
  const onLight = (background + 0.05) / (luminance("#161616") + 0.05);
  return { "--primary": color, "--primary-foreground": onDark > onLight ? "#ffffff" : "#161616" };
}
