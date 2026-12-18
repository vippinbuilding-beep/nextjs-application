import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { JobRunStatus } from "./apify";
import { queuedRunRow, type QueuedRunRow } from "./queue";
import type { ApifySourceRun } from "./sources/apify-run";

export type JobRunSource = string;

export interface JobRunLog {
  id: string;
  source: string;
  label: string;
  status: string;
  apify_run_id: string | null;
  started_at: string;
}

export async function startRunLog(
  db: SupabaseClient,
  args: { source: JobRunSource; label?: string; apifyRunId?: string; startedAt: Date },
): Promise<string> {
  const { data, error } = await db
    .from("job_source_runs")
    .insert({
      source: args.source,
      label: (args.label ?? "").slice(0, 200),
      apify_run_id: args.apifyRunId ?? null,
      started_at: args.startedAt.toISOString(),
    })
    .select("id")
    .single();
  if (error) throw new Error(`job_source_runs (início): ${error.message}`);
  return data.id as string;
}

/**
 * Fecha a execução. Só fecha se ainda estiver `running`: um webhook repetido
 * não muda o resultado. Devolve se foi esta chamada que fechou.
 */
export async function finishRunLog(
  db: SupabaseClient,
  id: string,
  result: { status: JobRunStatus; fetched?: number; newJobs?: number; error?: string | null; costUsd?: number | null },
): Promise<boolean> {
  const { data, error } = await db
    .from("job_source_runs")
    .update({
      status: result.status,
      finished_at: new Date().toISOString(),
      fetched: Math.max(0, result.fetched ?? 0),
      new_jobs: Math.max(0, result.newJobs ?? 0),
      error: result.error ? result.error.slice(0, 2000) : null,
      cost_usd: result.costUsd != null && result.costUsd >= 0 ? result.costUsd : null,
    })
    .eq("id", id)
    .eq("status", "running")
    .select("id");
  if (error) throw new Error(`job_source_runs (fim): ${error.message}`);
  return (data ?? []).length > 0;
}

export async function findRunByApifyId(db: SupabaseClient, apifyRunId: string): Promise<JobRunLog | null> {
  const { data, error } = await db
    .from("job_source_runs")
    .select("id, source, label, status, apify_run_id, started_at")
    .eq("apify_run_id", apifyRunId)
    .maybeSingle();
  if (error) throw new Error(`job_source_runs (busca): ${error.message}`);
  return (data as JobRunLog | null) ?? null;
}

/** Início da última execução `ok` da fonte (`null`: primeira coleta). */
export async function lastOkRunStart(db: SupabaseClient, source: JobRunSource): Promise<Date | null> {
  const { data, error } = await db
    .from("job_source_runs")
    .select("started_at")
    .eq("source", source)
    .eq("status", "ok")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`job_source_runs (última ok): ${error.message}`);
  return data ? new Date(data.started_at as string) : null;
}

/**
 * Execuções do Apify que nunca receberam webhook (falha depois de 2 h) e
 * buscas que nunca saíram da fila (falha depois de 20 h, antes da coleta
 * seguinte enfileirar as do dia).
 */
export async function failStaleRuns(db: SupabaseClient, now: Date): Promise<void> {
  const { error } = await db
    .from("job_source_runs")
    .update({ status: "failed", finished_at: now.toISOString(), error: "Sem resposta do Apify em 2 h." })
    .eq("status", "running")
    .lt("started_at", new Date(now.getTime() - 2 * 3600 * 1000).toISOString());
  if (error) throw new Error(`job_source_runs (antigas): ${error.message}`);
  const { error: queueError } = await db
    .from("job_source_runs")
    .update({ status: "failed", finished_at: now.toISOString(), error: "Não saiu da fila do Apify em 20 h." })
    .eq("status", "queued")
    .lt("started_at", new Date(now.getTime() - 20 * 3600 * 1000).toISOString());
  if (queueError) throw new Error(`job_source_runs (fila antiga): ${queueError.message}`);
}

// ── Fila das execuções do Apify ────────────────────────────────────────────

/** A fonte já tem busca na fila ou rodando (coleta repetida não enfileira de novo). */
export async function hasPendingApifyRuns(db: SupabaseClient, source: JobRunSource): Promise<boolean> {
  const { count, error } = await db
    .from("job_source_runs")
    .select("id", { count: "exact", head: true })
    .eq("source", source)
    .in("status", ["queued", "running"])
    .not("actor_id", "is", null);
  if (error) throw new Error(`job_source_runs (pendentes): ${error.message}`);
  return (count ?? 0) > 0;
}

export async function enqueueRuns(db: SupabaseClient, runs: ApifySourceRun[], now: Date): Promise<void> {
  if (runs.length === 0) return;
  const { error } = await db.from("job_source_runs").insert(runs.map((run) => queuedRunRow(run, now)));
  if (error) throw new Error(`job_source_runs (fila): ${error.message}`);
}

/** Execuções do Apify disparadas e ainda sem webhook (as fontes grátis não contam). */
export async function countRunningApifyRuns(db: SupabaseClient): Promise<number> {
  const { count, error } = await db
    .from("job_source_runs")
    .select("id", { count: "exact", head: true })
    .eq("status", "running")
    .not("actor_id", "is", null);
  if (error) throw new Error(`job_source_runs (rodando): ${error.message}`);
  return count ?? 0;
}

/** A fila, por ordem de chegada. */
export async function listQueuedRuns(db: SupabaseClient, limit: number): Promise<QueuedRunRow[]> {
  const { data, error } = await db
    .from("job_source_runs")
    .select("id, source, label, status, started_at, actor_id, run_input, run_options")
    .eq("status", "queued")
    .order("started_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(`job_source_runs (ler fila): ${error.message}`);
  return (data ?? []) as QueuedRunRow[];
}

/**
 * Tira a busca da fila para disparar. Só uma chamada consegue (dois webhooks
 * ao mesmo tempo não disparam a mesma busca). O início passa a ser agora, para
 * o prazo de 2 h contar do disparo.
 */
export async function claimQueuedRun(db: SupabaseClient, id: string, now: Date): Promise<boolean> {
  const { data, error } = await db
    .from("job_source_runs")
    .update({ status: "running", started_at: now.toISOString() })
    .eq("id", id)
    .eq("status", "queued")
    .select("id");
  if (error) throw new Error(`job_source_runs (tirar da fila): ${error.message}`);
  return (data ?? []).length > 0;
}

export async function setApifyRunId(db: SupabaseClient, id: string, apifyRunId: string): Promise<void> {
  const { error } = await db.from("job_source_runs").update({ apify_run_id: apifyRunId }).eq("id", id);
  if (error) throw new Error(`job_source_runs (id do Apify): ${error.message}`);
}

/** O Apify recusou por limite do plano: a busca volta para a fila. */
export async function requeueRun(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db
    .from("job_source_runs")
    .update({ status: "queued" })
    .eq("id", id)
    .eq("status", "running")
    .is("apify_run_id", null);
  if (error) throw new Error(`job_source_runs (voltar à fila): ${error.message}`);
}
