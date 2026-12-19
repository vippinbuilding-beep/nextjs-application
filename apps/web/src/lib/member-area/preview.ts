import type { CommunityPostPolicy } from "@vippin/core/models/community";

/** O que a apresentação pública da área mostra (vem de `get_member_area_preview`). */
export interface MemberAreaPreview {
  channels: {
    name: string;
    description?: string;
    postPolicy: CommunityPostPolicy;
    planNames: string[];
  }[];
  events: {
    id: string;
    title: string;
    startsAt: Date;
    durationMinutes: number;
    hasCover: boolean;
    planNames: string[];
  }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Tolera `null`, campos faltando e lixo; evento com data inválida é descartado. */
export function toMemberAreaPreview(raw: unknown): MemberAreaPreview | null {
  if (!isRecord(raw)) return null;

  const channels: MemberAreaPreview["channels"] = [];
  for (const c of Array.isArray(raw.channels) ? raw.channels : []) {
    if (!isRecord(c) || typeof c.name !== "string") continue;
    channels.push({
      name: c.name,
      description: typeof c.description === "string" && c.description ? c.description : undefined,
      postPolicy: c.postPolicy === "creator_only" ? "creator_only" : "members",
      planNames: toStrings(c.planNames),
    });
  }

  const events: MemberAreaPreview["events"] = [];
  for (const e of Array.isArray(raw.events) ? raw.events : []) {
    if (!isRecord(e) || typeof e.id !== "string" || typeof e.title !== "string") continue;
    if (typeof e.startsAt !== "string") continue;
    const startsAt = new Date(e.startsAt);
    if (Number.isNaN(startsAt.getTime())) continue;
    events.push({
      id: e.id,
      title: e.title,
      startsAt,
      durationMinutes: typeof e.durationMinutes === "number" ? e.durationMinutes : 0,
      hasCover: e.hasCover === true,
      planNames: toStrings(e.planNames),
    });
  }

  return { channels, events };
}

/** Menor preço mensal (centavos) entre os planos; `null` sem planos. */
export function lowestMonthlyCents(plans: { price_cents: number }[]): number | null {
  if (plans.length === 0) return null;
  return Math.min(...plans.map((p) => p.price_cents));
}
