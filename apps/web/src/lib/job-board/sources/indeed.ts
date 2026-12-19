import type { JobPayUnit, RawJob } from "@vippin/core/models/job-post";

import { RAW_TEXT_MAX, RAW_TITLE_MAX, clip, htmlToText, toIso } from "../text";
import { hoursSince, type ApifySourceRun } from "./apify-run";
import { EDITING_TITLE } from "./editing";
import { payRange } from "./pay";

export const INDEED_ACTOR = "valig~indeed-jobs-scraper";

export interface IndeedInput {
  country: string;
  title: string;
  location?: string;
  datePosted: "1" | "3" | "14";
  limit: number;
  [key: string]: unknown;
}

export interface IndeedJob {
  key: string;
  url: string;
  title: string;
  datePublished?: string | null;
  dateOnIndeed?: string | null;
  expired?: boolean;
  location?: { countryName?: string | null; countryCode?: string | null; city?: string | null } | null;
  employer?: { name?: string | null; logoUrl?: string | null } | null;
  attributes?: Record<string, string> | null;
  jobTypes?: Record<string, string> | null;
  baseSalary?: { min?: number | null; max?: number | null; unitOfWork?: string | null; currencyCode?: string | null } | null;
  description?: { text?: string | null; html?: string | null } | null;
}

/** Janela do Indeed em dias: a menor que cobre desde a última coleta boa. */
function indeedDatePosted(firstRun: boolean, since: Date, now: Date): IndeedInput["datePosted"] {
  if (firstRun) return "14";
  const hours = hoursSince(since, now);
  return hours <= 24 ? "1" : hours <= 72 ? "3" : "14";
}

/**
 * Brasil (presencial e remoto) e "video editor" remoto em US, UK, CA e AU.
 * Com duas coletas por dia, a janela de 1 dia: o teto de 100 por busca não
 * se gasta com vaga que já temos.
 */
export function indeedRuns({ firstRun, since, now }: { firstRun: boolean; since: Date; now: Date }): ApifySourceRun<IndeedInput>[] {
  const datePosted = indeedDatePosted(firstRun, since, now);
  const run = (country: string, title: string, location?: string): ApifySourceRun<IndeedInput> => ({
    source: "indeed",
    actorId: INDEED_ACTOR,
    label: `${title} (${country}${location ? `, ${location}` : ""})`,
    input: { country, title, ...(location ? { location } : {}), datePosted, limit: 100 },
    // O ator só roda com 256 MB.
    options: { timeoutSecs: 300, memoryMbytes: 256, maxItems: 100, maxTotalChargeUsd: 0.05 },
  });
  return [
    ...["editor de vídeo", "videomaker", "edição de vídeo", "motion designer"].map((t) => run("br", t)),
    ...["video editor", "youtube video editor", "short form video editor"].map((t) => run("us", t, "remote")),
    ...["uk", "ca", "au"].map((country) => run(country, "video editor", "remote")),
  ];
}

const UNITS: Record<string, JobPayUnit> = { HOUR: "hora", WEEK: "semana", MONTH: "mês", YEAR: "ano" };

export function indeedToJob(item: IndeedJob): RawJob | null {
  if (!item?.key || !item.title || !EDITING_TITLE.test(item.title)) return null;
  const postedAt = toIso(item.datePublished ?? item.dateOnIndeed);
  if (!postedAt || !item.url?.startsWith("https://")) return null;
  const country = item.location?.countryCode?.toUpperCase();
  const salary = item.baseSalary;
  const text = item.description?.text?.trim() || htmlToText(item.description?.html);
  return {
    id: `indeed-${item.key}`,
    source: "indeed",
    url: item.url,
    postedAt,
    rawTitle: clip(item.title.trim(), RAW_TITLE_MAX),
    rawText: clip(text || item.title, RAW_TEXT_MAX),
    pay: salary
      ? payRange(salary.min, salary.max, salary.currencyCode, UNITS[salary.unitOfWork ?? ""] ?? null)
      : null,
    location: country === "BR" ? "Aceita Brasil" : (item.location?.countryName?.trim() ?? ""),
    employer: { name: item.employer?.name ?? undefined, avatar: item.employer?.logoUrl ?? undefined },
    jobType: Object.values(item.jobTypes ?? {}).join(", "),
    hints: [item.location?.city ?? "", ...Object.values(item.attributes ?? {}).slice(0, 20)].filter(Boolean),
    expired: item.expired === true,
  };
}
