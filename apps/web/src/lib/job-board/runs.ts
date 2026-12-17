import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { JobRunStatus } from "./apify";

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

/** Execuções do Apify que nunca receberam webhook (marca como falha depois de 2 h). */
export async function failStaleRuns(db: SupabaseClient, now: Date): Promise<void> {
  const { error } = await db
    .from("job_source_runs")
    .update({ status: "failed", finished_at: now.toISOString(), error: "Sem resposta do Apify em 2 h." })
    .eq("status", "running")
    .lt("started_at", new Date(now.getTime() - 2 * 3600 * 1000).toISOString());
  if (error) throw new Error(`job_source_runs (antigas): ${error.message}`);
}
