import type { JobPayUnit, RawJob } from "@vippin/core/models/job-post";

import { RAW_TEXT_MAX, RAW_TITLE_MAX, clip, htmlToText, toIso } from "../text";
import { payRange } from "./pay";

/** Himalayas: API pública de busca, 20 por página, até 5 páginas por termo. */
export const HIMALAYAS_API = "https://himalayas.app/jobs/api/search";
export const HIMALAYAS_TERMS = ["video editor", "youtube editor", "short form editor"] as const;
export const HIMALAYAS_MAX_PAGES = 5;

export interface HimalayasJob {
  title: string;
  excerpt?: string;
  companyName?: string;
  companySlug?: string;
  companyLogo?: string | null;
  employmentType?: string | null;
  minSalary?: number | null;
  maxSalary?: number | null;
  salaryPeriod?: string | null;
  currency?: string | null;
  seniority?: string[];
  locationRestrictions?: string[];
  categories?: string[];
  parentCategories?: string[];
  description?: string | null;
  pubDate?: number;
  expiryDate?: number | null;
  applicationLink?: string;
  guid: string;
}

const EDITING = /video|edit|motion|clip|reel|short|youtube|post-?produc/i;

const PERIODS: Record<string, JobPayUnit> = {
  annual: "ano",
  yearly: "ano",
  monthly: "mês",
  weekly: "semana",
  hourly: "hora",
};

function locationLabel(countries: string[] | undefined): string {
  const list = (countries ?? []).map((c) => c.trim()).filter(Boolean);
  if (list.length === 0) return "Qualquer país";
  if (list.some((c) => /^(brazil|brasil)$/i.test(c))) return "Aceita Brasil";
  return `Só ${list.join(", ")}`;
}

/** `companies/<empresa>/jobs/<vaga>` → `himalayas-<empresa>-<vaga>`. */
function himalayasId(job: HimalayasJob): string | null {
  const match = /\/companies\/([^/]+)\/jobs\/([^/?#]+)/.exec(job.guid);
  return match ? `himalayas-${match[1]}-${match[2]}`.slice(0, 200) : null;
}

export function himalayasToJob(job: HimalayasJob, now: Date): RawJob | null {
  const categories = [...(job.categories ?? []), ...(job.parentCategories ?? [])].join(" ");
  if (!EDITING.test(job.title) && !EDITING.test(categories)) return null;
  const id = himalayasId(job);
  const postedAt = toIso(job.pubDate ? job.pubDate * 1000 : null);
  if (!id || !postedAt) return null;
  return {
    id,
    source: "himalayas",
    url: job.guid,
    postedAt,
    rawTitle: clip(job.title.trim(), RAW_TITLE_MAX),
    rawText: clip(htmlToText(job.description) || job.excerpt || job.title, RAW_TEXT_MAX),
    pay: payRange(job.minSalary, job.maxSalary, job.currency, PERIODS[job.salaryPeriod ?? ""] ?? null),
    location: locationLabel(job.locationRestrictions),
    employer: { name: job.companyName, avatar: job.companyLogo ?? undefined },
    jobType: job.employmentType ?? "",
    hints: [...(job.seniority ?? []), ...(job.categories ?? [])],
    expired: job.expiryDate ? job.expiryDate * 1000 < now.getTime() : false,
  };
}
