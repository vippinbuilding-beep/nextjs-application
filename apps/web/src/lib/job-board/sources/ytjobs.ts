import type { JobPayUnit, RawJob } from "@vippin/core/models/job-post";

import { RAW_TEXT_MAX, RAW_TITLE_MAX, clip, dateOnlyToIso, htmlToText } from "../text";
import { payRange } from "./pay";

/**
 * YT Jobs: API pública (`app.ytjobs.co/api/jobs`), 15 vagas por página. O
 * filtro de área na query é ignorado pela API, então a coleta lê todas as
 * páginas e fica com a área 1 (edição de vídeo). A lista não traz a data nem a
 * descrição: o detalhe (`/api/jobs/{id}`) só é buscado para vagas novas.
 */
export const YTJOBS_API = "https://app.ytjobs.co/api/jobs";
export const YTJOBS_PAGE_PAUSE_MS = 600;

export interface YtJobsListItem {
  id: string;
  jobTitle: string;
  functionalArea: string;
  jobType: string;
  locationType?: string | null;
  location?: string | null;
  minSalary?: number | null;
  maxSalary?: number | null;
  status?: string;
  company?: { name?: string; avatar?: string | null; abvSubscribers?: string };
}

export interface YtJobsDetail {
  id: string;
  htmlContent?: string | null;
  description?: string | null;
  requirement?: string | null;
  idealCandidate?: string | null;
  createdAt?: string | null;
  minimumExperience?: number | null;
  requiredLanguages?: unknown;
  styles?: { name?: string }[];
  skills?: { name?: string }[];
  company?: { name?: string; avatar?: string | null; subscribers?: number | null };
}

export interface YtJobsListPage {
  data: YtJobsListItem[];
  meta?: { current_page?: number; last_page?: number };
}

/** Área 1 da YT Jobs = edição de vídeo. */
export function isYtJobsVideoEditing(item: YtJobsListItem): boolean {
  return String(item.functionalArea) === "1" && (item.status ?? "active") === "active";
}

/** `jobType`: 1 por projeto, 3 tempo integral (salário anual), 5 meio período. */
const JOB_TYPES: Record<string, { label: string; unit: JobPayUnit | null }> = {
  "1": { label: "Por projeto", unit: "projeto" },
  "3": { label: "Tempo integral", unit: "ano" },
  "5": { label: "Meio período", unit: null },
};

function names(list: { name?: string }[] | undefined): string[] {
  return (list ?? []).map((item) => item.name?.trim() ?? "").filter(Boolean);
}

export function ytjobsToJob(item: YtJobsListItem, detail: YtJobsDetail): RawJob | null {
  const postedAt = dateOnlyToIso(detail.createdAt);
  if (!postedAt) return null;
  const type = JOB_TYPES[String(item.jobType)];
  const remote = (item.locationType ?? "Remote").toLowerCase() === "remote";
  const text = [detail.htmlContent, detail.description, detail.requirement, detail.idealCandidate]
    .map(htmlToText)
    .filter(Boolean)
    .join("\n");
  const languages = Array.isArray(detail.requiredLanguages)
    ? detail.requiredLanguages.map((l) => (typeof l === "string" ? l : (l as { name?: string })?.name ?? "")).filter(Boolean)
    : [];
  return {
    id: `ytjobs-${item.id}`,
    source: "ytjobs",
    url: `https://ytjobs.co/job/${item.id}`,
    postedAt,
    rawTitle: clip(item.jobTitle.trim(), RAW_TITLE_MAX),
    rawText: clip(text || item.jobTitle, RAW_TEXT_MAX),
    pay: payRange(item.minSalary, item.maxSalary, "USD", type?.unit ?? null),
    location: remote ? "Qualquer país" : (item.location?.trim() || ""),
    employer: {
      name: detail.company?.name ?? item.company?.name,
      avatar: detail.company?.avatar ?? item.company?.avatar ?? undefined,
      subscribers: detail.company?.subscribers ?? undefined,
    },
    jobType: type?.label ?? "",
    hints: [
      item.locationType ?? "",
      remote ? "" : (item.location ?? ""),
      detail.minimumExperience ? `${detail.minimumExperience}+ anos de experiência` : "",
      ...languages,
      ...names(detail.styles),
      ...names(detail.skills),
    ].filter(Boolean),
  };
}
