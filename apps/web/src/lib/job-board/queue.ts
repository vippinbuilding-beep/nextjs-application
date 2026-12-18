import type { JobSource } from "@vippin/core/models/job-post";

import type { ApifySourceRun } from "./sources/apify-run";

/** Plano grátis do Apify: no máximo 5 execuções ao mesmo tempo. */
export const APIFY_FREE_TIER_CONCURRENCY = 5;

/**
 * `APIFY_FREE_TIER=true`: a coleta usa a fila e dispara no máximo 5 por vez
 * (cada webhook libera a próxima). Sem a variável (plano pago), sem limite:
 * todas as execuções saem de uma vez.
 */
export function apifyMaxConcurrent(value: string | undefined): number {
  const on = ["true", "1", "yes"].includes((value ?? "").trim().toLowerCase());
  return on ? APIFY_FREE_TIER_CONCURRENCY : Number.POSITIVE_INFINITY;
}

/** Quantas execuções da fila disparar agora. */
export function slotsToStart({ running, queued, limit }: { running: number; queued: number; limit: number }): number {
  return Math.max(0, Math.min(queued, limit - running));
}

/**
 * O Apify recusou por falta de capacidade do plano (execuções simultâneas ou
 * memória). A execução volta para a fila em vez de falhar.
 */
export function isApifyCapacityError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /concurrent (actor )?runs|memory limit/i.test(err.message);
}

export interface QueuedRunRow {
  id: string;
  source: string;
  label: string;
  status: string;
  started_at: string;
  actor_id: string | null;
  run_input: Record<string, unknown> | null;
  run_options: ApifySourceRun["options"] | null;
}

/** Linha de `job_source_runs` para a execução esperar na fila. */
export function queuedRunRow(run: ApifySourceRun, now: Date): Omit<QueuedRunRow, "id"> {
  return {
    source: run.source,
    label: run.label.slice(0, 200),
    status: "queued",
    started_at: now.toISOString(),
    actor_id: run.actorId,
    run_input: run.input as Record<string, unknown>,
    run_options: run.options,
  };
}

/** A execução guardada na fila, pronta para disparar (`null` se a linha está incompleta). */
export function runFromQueuedRow(row: QueuedRunRow): ApifySourceRun | null {
  if (!row.actor_id || !row.run_input || !row.run_options) return null;
  return {
    source: row.source as JobSource,
    actorId: row.actor_id,
    label: row.label,
    input: row.run_input,
    options: row.run_options,
  };
}
