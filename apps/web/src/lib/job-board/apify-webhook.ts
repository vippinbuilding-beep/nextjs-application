import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import type { RawJob } from "@vippin/core/models/job-post";

import { getActorRun, getDatasetItems, mapApifyStatus } from "./apify";
import { runFromQueuedRow } from "./queue";
import { enqueueRuns, finishRunLog, findRunByApifyId } from "./runs";
import { APIFY_SOURCES, isApifySource } from "./sources/registry";
import { mergeJobs, refreshBoardStatus } from "./store";

/** Teto de itens lidos de um dataset (os atores já têm `maxItems`). */
const DATASET_LIMIT = 2000;

/**
 * Uma execução do Apify terminou. O corpo do webhook é só um aviso: a
 * execução é lida de novo na API com o nosso token, e só segue se for uma
 * execução que nós disparamos e que ainda está aberta no log (webhook
 * repetido não faz nada).
 */
export async function handleApifyRunFinished(apifyRunId: string): Promise<{ handled: boolean; reason?: string }> {
  const db = createSupabaseAdminClient();
  const log = await findRunByApifyId(db, apifyRunId);
  if (!log) return { handled: false, reason: "execução desconhecida" };
  if (log.status !== "running") return { handled: false, reason: "já processada" };
  if (!isApifySource(log.source)) return { handled: false, reason: "fonte inválida" };

  const run = await getActorRun(apifyRunId);
  const status = mapApifyStatus(run.status);
  if (!status) return { handled: false, reason: `ainda ${run.status}` };

  if (status === "failed") {
    await finishRunLog(db, log.id, {
      status,
      error: run.statusMessage ?? `Apify: ${run.status}`,
      costUsd: run.usageTotalUsd ?? null,
    });
    return { handled: true };
  }

  // Sucesso ou timeout: o dataset (mesmo parcial) é aproveitado.
  const items = await getDatasetItems(run.defaultDatasetId, DATASET_LIMIT);
  const { toJob, nextPage } = APIFY_SOURCES[log.source];
  const jobs = items.map((item) => toJob(item)).filter((job): job is RawJob => job !== null);
  const now = new Date();
  const { newJobs } = await mergeJobs(db, { jobs, now });
  const closed = await finishRunLog(db, log.id, {
    status,
    fetched: items.length,
    newJobs,
    error: status === "timed_out" ? "Execução estourou o tempo; o dataset parcial foi guardado." : null,
    costUsd: run.usageTotalUsd ?? null,
  });
  if (closed) {
    // Fonte paginada (X): página cheia põe a seguinte na fila; quem chamou
    // dispara a fila logo depois. Timeout não pagina (a página veio pela metade).
    const run = status === "ok" && nextPage ? runFromQueuedRow(log) : null;
    const next = run ? nextPage!(run, items) : null;
    if (next) await enqueueRuns(db, [next], now);
    await refreshBoardStatus(db, now);
  }
  return { handled: closed };
}
