import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { RawJob } from "@vippin/core/models/job-post";

import {
  HIMALAYAS_API,
  HIMALAYAS_MAX_PAGES,
  HIMALAYAS_TERMS,
  himalayasToJob,
  type HimalayasJob,
} from "./sources/himalayas";
import {
  YTJOBS_API,
  YTJOBS_PAGE_PAUSE_MS,
  isYtJobsVideoEditing,
  ytjobsToJob,
  type YtJobsDetail,
  type YtJobsListItem,
  type YtJobsListPage,
} from "./sources/ytjobs";
import { knownJobIds, mergeJobs } from "./store";

const REQUEST_TIMEOUT_MS = 20_000;
/** Teto de páginas do YT Jobs (hoje são ~38). */
const YTJOBS_MAX_PAGES = 80;

export interface FreeSourceResult {
  fetched: number;
  newJobs: number;
  /** Leu a listagem inteira: dá para fechar as vagas que sumiram. */
  complete: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible)" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${new URL(url).host} ${response.status}`);
  return (await response.json()) as T;
}

/**
 * YT Jobs: lê todas as páginas (o filtro de área da API não funciona) e fica
 * com a edição de vídeo. Detalhe só das vagas novas, com pausa entre pedidos;
 * o que não couber no prazo entra no dia seguinte.
 */
export async function collectYtJobs(
  db: SupabaseClient,
  { deadline, now }: { deadline: number; now: Date },
): Promise<FreeSourceResult> {
  const items: YtJobsListItem[] = [];
  let complete = true;
  let lastPage = 1;
  for (let page = 1; page <= Math.min(lastPage, YTJOBS_MAX_PAGES); page++) {
    if (Date.now() > deadline) {
      complete = false;
      break;
    }
    const body = await getJson<YtJobsListPage>(`${YTJOBS_API}?page=${page}`);
    items.push(...(body.data ?? []));
    lastPage = body.meta?.last_page ?? page;
    await sleep(YTJOBS_PAGE_PAUSE_MS);
  }

  const editing = items.filter(isYtJobsVideoEditing);
  const ids = editing.map((item) => `ytjobs-${item.id}`);
  const known = await knownJobIds(db, ids);
  const jobs: RawJob[] = [];
  for (const item of editing) {
    if (known.has(`ytjobs-${item.id}`)) continue;
    if (Date.now() > deadline) break;
    try {
      const body = await getJson<{ data?: YtJobsDetail } & YtJobsDetail>(`${YTJOBS_API}/${encodeURIComponent(item.id)}`);
      const job = ytjobsToJob(item, body.data ?? body);
      if (job) jobs.push(job);
    } catch (err) {
      console.warn("[job-board] YT Jobs detalhe", item.id, err instanceof Error ? err.message : err);
    }
    await sleep(YTJOBS_PAGE_PAUSE_MS);
  }

  const { newJobs } = await mergeJobs(db, { jobs, seenIds: ids, now });
  return { fetched: editing.length, newJobs, complete };
}

/** Himalayas: 3 termos, até 5 páginas cada; para na primeira página vazia. */
export async function collectHimalayas(
  db: SupabaseClient,
  { deadline, now }: { deadline: number; now: Date },
): Promise<FreeSourceResult> {
  const jobs: RawJob[] = [];
  let complete = true;
  for (const term of HIMALAYAS_TERMS) {
    for (let page = 1; page <= HIMALAYAS_MAX_PAGES; page++) {
      if (Date.now() > deadline) {
        complete = false;
        break;
      }
      const params = new URLSearchParams({ q: term, page: String(page) });
      const body = await getJson<{ jobs?: HimalayasJob[] }>(`${HIMALAYAS_API}?${params}`);
      const found = body.jobs ?? [];
      for (const item of found) {
        const job = himalayasToJob(item, now);
        if (job) jobs.push(job);
      }
      if (found.length === 0) break;
    }
  }
  const { newJobs } = await mergeJobs(db, { jobs, now });
  return { fetched: new Set(jobs.map((j) => j.id)).size, newJobs, complete };
}
