import type { JobSource, RawJob } from "@vippin/core/models/job-post";
import { jobClosesAt } from "@vippin/core/domain/job-board";

/** Colunas que a coleta grava numa vaga nova. */
export interface JobPostInsertRow {
  id: string;
  source: JobSource;
  url: string;
  posted_at: string;
  first_seen: string;
  last_seen: string;
  closes_at: string | null;
  is_open: boolean;
  raw_title: string;
  raw_text: string;
  source_data: Omit<RawJob, "id" | "source" | "url" | "postedAt" | "rawTitle" | "rawText">;
}

function isOpenAt(job: RawJob, now: Date): boolean {
  if (job.expired) return false;
  const closesAt = jobClosesAt(job.source, job.postedAt);
  return !closesAt || closesAt.getTime() > now.getTime();
}

export function toInsertRow(job: RawJob, now: Date): JobPostInsertRow {
  const { id, source, url, postedAt, rawTitle, rawText, ...rest } = job;
  const sourceData = Object.fromEntries(
    Object.entries(rest).filter(([, value]) => value !== undefined),
  ) as JobPostInsertRow["source_data"];
  return {
    id,
    source,
    url,
    posted_at: postedAt,
    first_seen: now.toISOString(),
    last_seen: now.toISOString(),
    closes_at: jobClosesAt(source, postedAt)?.toISOString() ?? null,
    is_open: isOpenAt(job, now),
    raw_title: rawTitle,
    raw_text: rawText,
    source_data: sourceData,
  };
}

/** A linha (ou o que a triagem lê dela) volta a ser a vaga crua. */
export function rawJobFromRow(row: {
  id: string;
  source: string;
  url: string;
  posted_at: string;
  raw_title: string;
  raw_text: string;
  source_data: unknown;
}): RawJob {
  return {
    ...((row.source_data ?? {}) as Partial<RawJob>),
    id: row.id,
    source: row.source as JobSource,
    url: row.url,
    postedAt: row.posted_at,
    rawTitle: row.raw_title,
    rawText: row.raw_text,
  };
}

export interface MergePlan {
  inserts: JobPostInsertRow[];
  /** Já existiam e seguem abertas: `last_seen` e `is_open = true`. */
  openIds: string[];
  /** Já existiam e fecharam (expiradas ou fora do prazo). */
  closedIds: string[];
}

/**
 * Vaga nova entra inteira. A que já existe só é "tocada" (`last_seen`,
 * `is_open`): o texto original e a triagem ficam como estão, para a IA não
 * ler de novo. `seenIds` são vagas vistas na listagem sem o detalhe (YT Jobs).
 */
export function planMerge(args: {
  jobs: readonly RawJob[];
  seenIds?: readonly string[];
  existingIds: ReadonlySet<string>;
  now: Date;
}): MergePlan {
  const plan: MergePlan = { inserts: [], openIds: [], closedIds: [] };
  const handled = new Set<string>();
  for (const job of args.jobs) {
    if (handled.has(job.id)) continue;
    handled.add(job.id);
    if (args.existingIds.has(job.id)) {
      (isOpenAt(job, args.now) ? plan.openIds : plan.closedIds).push(job.id);
    } else {
      plan.inserts.push(toInsertRow(job, args.now));
    }
  }
  for (const id of args.seenIds ?? []) {
    if (handled.has(id) || !args.existingIds.has(id)) continue;
    handled.add(id);
    plan.openIds.push(id);
  }
  return plan;
}
