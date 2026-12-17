import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  MIN_TEXT_FOR_TRIAGE,
  TRIAGE_BATCH_SIZE,
  TRIAGE_MAX_ATTEMPTS,
  TRIAGE_PARALLEL,
  TRIAGE_PROMPT_VERSION,
  buildBoardFields,
  parseTriageResponse,
  type JobBoardFields,
} from "@vippin/core/domain/job-board";
import type { JobTriage, RawJob } from "@vippin/core/models/job-post";

import { rawJobFromRow } from "./merge";
import { finishRunLog, startRunLog } from "./runs";
import { buildTriageMessages, callTriageModel, triageConfigError } from "./triage-model";

/** Reserva vencida: a execução que reservou morreu no meio. */
const CLAIM_TTL_MS = 5 * 60 * 1000;
/** Tempo que um lote pode levar (chamada + uma nova tentativa). */
const ROUND_BUDGET_MS = 130_000;

interface QueueRow {
  id: string;
  source: string;
  url: string;
  posted_at: string;
  raw_title: string;
  raw_text: string;
  source_data: unknown;
  triage_attempts: number;
}

export interface TriageSummary {
  triaged: number;
  visible: number;
  failed: number;
  skipped: number;
  costUsd: number;
}

function boardColumns(fields: JobBoardFields) {
  return {
    visible: fields.visible,
    title: fields.title,
    summary: fields.summary,
    pay_min_cents: fields.payMinCents,
    pay_max_cents: fields.payMaxCents,
    pay_currency: fields.payCurrency,
    pay_unit: fields.payUnit,
    format: fields.format,
    niche: fields.niche,
    keywords: fields.keywords,
    work_mode: fields.workMode,
    city: fields.city,
    job_type: fields.jobType.slice(0, 60),
    location: fields.location.slice(0, 120),
    beginner_ok: fields.beginnerOk,
    paid_trial: fields.paidTrial,
    subscribers: fields.subscribers,
    avatar_url: fields.avatarUrl,
    employer_name: fields.employerName.slice(0, 200),
    lang: fields.lang,
    origin: fields.origin,
    is_good_pay: fields.isGoodPay,
  };
}

/** Reserva até `limit` vagas da fila (abertas, sem a versão atual, com tentativas sobrando). */
async function claimQueue(db: SupabaseClient, limit: number, now: Date): Promise<QueueRow[]> {
  const staleClaim = now.getTime() - CLAIM_TTL_MS;
  const staleIso = new Date(staleClaim).toISOString();
  const { data, error } = await db
    .from("job_posts")
    .select("id, triage_claimed_at")
    .eq("is_open", true)
    .or(`triage_version.is.null,triage_version.neq.${TRIAGE_PROMPT_VERSION}`)
    .lt("triage_attempts", TRIAGE_MAX_ATTEMPTS)
    .order("first_seen", { ascending: true })
    .limit(limit * 3);
  if (error) throw new Error(`job_posts (fila): ${error.message}`);
  const ids = (data ?? [])
    .filter((row) => !row.triage_claimed_at || Date.parse(row.triage_claimed_at as string) < staleClaim)
    .slice(0, limit)
    .map((row) => row.id as string);
  if (ids.length === 0) return [];
  // A reserva só pega quem ainda está livre: outra triagem pode ter chegado antes.
  const { data: claimed, error: claimError } = await db
    .from("job_posts")
    .update({ triage_claimed_at: now.toISOString() })
    .in("id", ids)
    .or(`triage_claimed_at.is.null,triage_claimed_at.lt."${staleIso}"`)
    .select("id, source, url, posted_at, raw_title, raw_text, source_data, triage_attempts");
  if (claimError) throw new Error(`job_posts (reserva): ${claimError.message}`);
  return (claimed ?? []) as QueueRow[];
}

async function saveTriage(db: SupabaseClient, job: RawJob, triage: JobTriage | null, now: Date): Promise<boolean> {
  const base = {
    triage_version: TRIAGE_PROMPT_VERSION,
    triaged_at: now.toISOString(),
    triage_claimed_at: null,
  };
  const patch = triage
    ? { ...base, triage, ...boardColumns(buildBoardFields(job, triage)) }
    : { ...base, triage: { skipped: "texto curto" }, visible: false };
  const { error } = await db.from("job_posts").update(patch).eq("id", job.id);
  if (error) throw new Error(`job_posts (triagem ${job.id}): ${error.message}`);
  return "visible" in patch && patch.visible === true;
}

async function releaseFailed(db: SupabaseClient, rows: QueueRow[]): Promise<void> {
  for (const row of rows) {
    await db
      .from("job_posts")
      .update({ triage_attempts: row.triage_attempts + 1, triage_claimed_at: null })
      .eq("id", row.id);
  }
}

/** Um lote: chama a IA, tenta de novo uma vez se a resposta não der para ler. */
async function triageBatch(
  db: SupabaseClient,
  rows: QueueRow[],
  now: Date,
  summary: TriageSummary,
): Promise<void> {
  const jobs = rows.map(rawJobFromRow);
  const ids = jobs.map((job) => job.id);
  let result: Map<string, JobTriage> | null = null;
  for (let attempt = 0; attempt < 2 && !result; attempt++) {
    try {
      const response = await callTriageModel(buildTriageMessages(jobs));
      summary.costUsd += response.costUsd ?? 0;
      result = parseTriageResponse(response.content, ids);
    } catch (err) {
      if (attempt === 1) console.error("[job-board] triagem falhou", err instanceof Error ? err.message : err);
    }
  }
  const missing: QueueRow[] = [];
  for (const [index, job] of jobs.entries()) {
    const triage = result?.get(job.id);
    if (!triage) {
      missing.push(rows[index]!);
      continue;
    }
    if (await saveTriage(db, job, triage, now)) summary.visible++;
    summary.triaged++;
  }
  summary.failed += missing.length;
  await releaseFailed(db, missing);
}

/**
 * Tria as vagas pendentes até o prazo: lotes de 12, 3 em paralelo. O que não
 * couber fica na fila para a próxima chamada (fim do cron, cada webhook, ou o
 * botão do dashboard). Salva cada vaga assim que a IA responde.
 */
export async function runTriage(db: SupabaseClient, { deadline }: { deadline: number }): Promise<TriageSummary> {
  const summary: TriageSummary = { triaged: 0, visible: 0, failed: 0, skipped: 0, costUsd: 0 };
  // Sem chave ou modelo, nem reserva vagas: falha de configuração não gasta
  // as tentativas delas (senão travam e nunca mais são triadas).
  const configError = triageConfigError(process.env);
  if (configError) {
    console.error("[job-board] triagem não rodou:", configError);
    return summary;
  }
  const startedAt = new Date();
  let logId: string | null = null;
  try {
    while (Date.now() + ROUND_BUDGET_MS < deadline) {
      const now = new Date();
      const rows = await claimQueue(db, TRIAGE_BATCH_SIZE * TRIAGE_PARALLEL, now);
      if (rows.length === 0) break;
      logId ??= await startRunLog(db, { source: "triage", label: `prompt v${TRIAGE_PROMPT_VERSION}`, startedAt });

      const ready: QueueRow[] = [];
      for (const row of rows) {
        if (row.raw_text.trim().length < MIN_TEXT_FOR_TRIAGE) {
          await saveTriage(db, rawJobFromRow(row), null, now);
          summary.skipped++;
        } else {
          ready.push(row);
        }
      }
      const batches: QueueRow[][] = [];
      for (let i = 0; i < ready.length; i += TRIAGE_BATCH_SIZE) batches.push(ready.slice(i, i + TRIAGE_BATCH_SIZE));
      await Promise.all(batches.map((batch) => triageBatch(db, batch, now, summary)));
    }
  } finally {
    if (logId) {
      await finishRunLog(db, logId, {
        status: summary.failed > 0 && summary.triaged === 0 ? "failed" : "ok",
        fetched: summary.triaged + summary.failed + summary.skipped,
        newJobs: summary.visible,
        error: summary.failed > 0 ? `${summary.failed} vaga(s) sem resposta válida da IA.` : null,
        costUsd: Math.round(summary.costUsd * 10000) / 10000,
      }).catch(() => {});
    }
  }
  return summary;
}
