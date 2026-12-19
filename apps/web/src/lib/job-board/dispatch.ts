import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { startActorRun } from "./apify";
import { apifyMaxConcurrent, isApifyCapacityError, runFromQueuedRow, slotsToStart } from "./queue";
import {
  claimQueuedRun,
  countRunningApifyRuns,
  finishRunLog,
  listQueuedRuns,
  requeueRun,
  setApifyRunId,
} from "./runs";

/** Teto de linhas lidas da fila por chamada (uma coleta enfileira ~21). */
const QUEUE_READ_LIMIT = 100;

export interface DispatchResult {
  started: number;
  failed: number;
  /** O Apify recusou por limite do plano; a busca voltou para a fila. */
  requeued: boolean;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Dispara as buscas da fila até o limite de execuções simultâneas
 * (`APIFY_FREE_TIER`: 5; sem ela, todas). Roda na coleta e a cada webhook,
 * quando uma execução termina e abre vaga.
 */
export async function dispatchQueuedRuns(
  db: SupabaseClient,
  { webhookUrl, now = new Date() }: { webhookUrl: string; now?: Date },
): Promise<DispatchResult> {
  const limit = apifyMaxConcurrent(process.env.APIFY_FREE_TIER);
  const result: DispatchResult = { started: 0, failed: 0, requeued: false };

  const queued = await listQueuedRuns(db, QUEUE_READ_LIMIT);
  if (queued.length === 0) return result;
  const running = Number.isFinite(limit) ? await countRunningApifyRuns(db) : 0;
  const slots = slotsToStart({ running, queued: queued.length, limit });

  for (const row of queued) {
    if (result.started >= slots) break;
    if (!(await claimQueuedRun(db, row.id, now))) continue;
    const run = runFromQueuedRow(row);
    if (!run) {
      await finishRunLog(db, row.id, { status: "failed", error: "Busca da fila sem ator ou input." });
      result.failed++;
      continue;
    }
    try {
      const info = await startActorRun(run, webhookUrl);
      await setApifyRunId(db, row.id, info.id);
      result.started++;
    } catch (err) {
      if (isApifyCapacityError(err)) {
        // Sem vaga no Apify agora: espera o próximo webhook.
        await requeueRun(db, row.id);
        result.requeued = true;
        break;
      }
      await finishRunLog(db, row.id, { status: "failed", error: errorMessage(err) });
      result.failed++;
    }
  }
  return result;
}
