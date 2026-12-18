import type { JobPay, JobPayUnit, RawJob } from "@vippin/core/models/job-post";

import { RAW_TEXT_MAX, RAW_TITLE_MAX, clip, dateOnlyToIso, htmlToText } from "../text";
import { hoursSince, type ApifySourceRun } from "./apify-run";
import { EDITING_TITLE } from "./editing";

export const LINKEDIN_ACTOR = "valig~linkedin-jobs-scraper";

const BRAZIL_TERMS = ["editor de vídeo", "videomaker", "video editor", "motion designer", "edição de vídeo"];
const LATAM_TERMS = ["video editor", "youtube editor", "motion designer"];

export interface LinkedinInput {
  keywords: string;
  location: string;
  datePosted: "r86400" | "r604800";
  limit: number;
  [key: string]: unknown;
}

export interface LinkedinJob {
  id: string;
  url: string;
  title: string;
  location?: string;
  companyName?: string;
  experienceLevel?: string;
  contractType?: string;
  workType?: string;
  salary?: string;
  postedDate?: string;
  description?: string;
  descriptionHtml?: string;
}

/**
 * Primeira coleta olha 7 dias; as seguintes, 24 h (o LinkedIn só aceita 24 h,
 * 1 semana ou 1 mês). Se a última coleta boa foi há mais de 24 h, 7 dias.
 */
export function linkedinRuns({ firstRun, since, now }: { firstRun: boolean; since: Date; now: Date }): ApifySourceRun<LinkedinInput>[] {
  const datePosted = firstRun || hoursSince(since, now) > 24 ? "r604800" : "r86400";
  const run = (keywords: string, location: string, limit: number): ApifySourceRun<LinkedinInput> => ({
    source: "linkedin",
    actorId: LINKEDIN_ACTOR,
    label: `${keywords} (${location})`,
    input: { keywords, location, datePosted, limit },
    // O ator só roda com 128 MB.
    options: { timeoutSecs: 300, memoryMbytes: 128, maxItems: limit, maxTotalChargeUsd: 0.1 },
  });
  return [
    ...BRAZIL_TERMS.map((term) => run(term, "Brazil", 100)),
    ...LATAM_TERMS.map((term) => run(term, "Latin America", 60)),
  ];
}

const CURRENCIES: Record<string, string> = { "R$": "BRL", "CA$": "CAD", "A$": "AUD", "US$": "USD", $: "USD", "€": "EUR", "£": "GBP" };
const UNITS: Record<string, JobPayUnit> = { hr: "hora", wk: "semana", mo: "mês", yr: "ano" };

/** "R$3,000.00/mo - R$3,100.00/mo" → faixa em centavos, na moeda publicada. */
export function parseLinkedinSalary(value: string | null | undefined): JobPay | null {
  if (!value) return null;
  const parts = [...value.matchAll(/(R\$|CA\$|A\$|US\$|\$|€|£)\s?([\d,]+(?:\.\d+)?)(?:\s?\/\s?(hr|wk|mo|yr))?/g)];
  if (parts.length === 0) return null;
  const amounts = parts.map((p) => Math.round(Number(p[2]!.replace(/,/g, "")) * 100));
  if (amounts.some((n) => !Number.isFinite(n) || n <= 0)) return null;
  const unit = parts.map((p) => (p[3] ? UNITS[p[3]] : undefined)).find(Boolean) ?? null;
  return {
    minCents: Math.min(...amounts),
    maxCents: Math.max(...amounts),
    currency: CURRENCIES[parts[0]![1]!] ?? "USD",
    unit,
  };
}

function locationLabel(location: string | undefined): string {
  if (!location) return "";
  if (/brazil|brasil/i.test(location)) return "Aceita Brasil";
  if (/latin america|latam|am[ée]rica latina/i.test(location)) return "América Latina";
  return location.trim();
}

export function linkedinToJob(item: LinkedinJob): RawJob | null {
  if (!item?.id || !item.title || !EDITING_TITLE.test(item.title)) return null;
  const postedAt = dateOnlyToIso(item.postedDate);
  if (!postedAt || !item.url?.startsWith("https://")) return null;
  // O `description` do ator gruda as linhas; o HTML tem as quebras.
  const text = htmlToText(item.descriptionHtml) || item.description?.trim() || "";
  return {
    id: `linkedin-${item.id}`,
    source: "linkedin",
    url: item.url,
    postedAt,
    rawTitle: clip(item.title.trim(), RAW_TITLE_MAX),
    rawText: clip(text || item.title, RAW_TEXT_MAX),
    pay: parseLinkedinSalary(item.salary),
    location: locationLabel(item.location),
    employer: { name: item.companyName },
    jobType: item.contractType ?? "",
    hints: [item.location, item.experienceLevel, item.workType, item.contractType].filter(
      (hint): hint is string => Boolean(hint),
    ),
  };
}
