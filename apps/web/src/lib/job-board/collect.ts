import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import type { JobSource } from "@vippin/core/models/job-post";

import { checkJobBoardAlerts } from "./alerts";
import { apifyWebhookUrlFromEnv, enabledJobSources, freeSourceOrder } from "./config";
import { dispatchQueuedRuns } from "./dispatch";
import { collectHimalayas, collectYtJobs, type FreeSourceResult } from "./free-sources";
import { enqueueRuns, finishRunLog, failStaleRuns, hasPendingApifyRuns, lastOkRunStart, startRunLog } from "./runs";
import { APIFY_SOURCES, isApifySource } from "./sources/registry";
import { closeExpiredWindows, closeMissingListing, refreshBoardStatus } from "./store";

/** Primeira coleta de uma fonte: 7 dias, como no SME. */
const FIRST_RUN_LOOKBACK_MS = 7 * 86_400_000;
/** Fonte de uma coleta por dia: pula a coleta da tarde se a da manhã deu certo. */
const ONCE_A_DAY_GAP_MS = 20 * 3600 * 1000;

const FREE_SOURCES: Partial<
  Record<JobSource, (db: ReturnType<typeof createSupabaseAdminClient>, ctx: { deadline: number; now: Date }) => Promise<FreeSourceResult>>
> = {
  ytjobs: collectYtJobs,
  himalayas: collectHimalayas,
};

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Coleta (cron às 08:00 e às 18:00 de Brasília). Dispara primeiro os atores do
 * Apify (levam minutos; cada um avisa no webhook quando termina) e depois lê
 * as fontes grátis dentro do prazo. A triagem roda depois, em `after()`.
 */
/** `daily`: a coleta da manhã, a única que confere os alertas do dia. */
export async function runJobsCollect({ deadline, daily = true }: { deadline: number; daily?: boolean }) {
  const db = createSupabaseAdminClient();
  const now = new Date();
  const sources = enabledJobSources(process.env.JOBS_SOURCES);
  const summary: Record<string, unknown> = {};

  await failStaleRuns(db, now);
  // Coleta pedida no dashboard não mexe na comparação diária do alerta.
  if (daily) await checkJobBoardAlerts(db, now);
  await closeExpiredWindows(db, now);

  const token = process.env.APIFY_TOKEN;
  const webhookUrl = apifyWebhookUrlFromEnv();
  const apifySources = sources.filter(isApifySource);
  for (const source of apifySources) {
    if (!token || !webhookUrl) {
      summary[source] = {
        error: "Apify não configurado (APIFY_TOKEN, APIFY_WEBHOOK_SECRET e NEXT_PUBLIC_SITE_URL ou VERCEL_BRANCH_URL).",
      };
      continue;
    }
    // Coleta repetida (dashboard, link manual) não paga a mesma busca duas vezes.
    if (await hasPendingApifyRuns(db, source)) {
      summary[source] = { skipped: "busca anterior ainda na fila ou rodando" };
      continue;
    }
    const lastOk = await lastOkRunStart(db, source);
    if (APIFY_SOURCES[source].oncePerDay && lastOk && now.getTime() - lastOk.getTime() < ONCE_A_DAY_GAP_MS) {
      summary[source] = { skipped: "uma coleta por dia; a de hoje já rodou" };
      continue;
    }
    const runs = APIFY_SOURCES[source].runs({
      firstRun: !lastOk,
      since: lastOk ?? new Date(now.getTime() - FIRST_RUN_LOOKBACK_MS),
      now,
    });
    await enqueueRuns(db, runs, now);
    summary[source] = { queued: runs.length };
  }
  // Dispara o que couber (plano grátis: 5; o resto sai a cada webhook).
  if (token && webhookUrl && apifySources.length > 0) {
    summary.apify = await dispatchQueuedRuns(db, { webhookUrl, now }).catch((err) => ({ error: errorMessage(err) }));
  }

  let checked = 0;
  for (const source of freeSourceOrder(sources)) {
    const collect = FREE_SOURCES[source];
    if (!collect) continue;
    const startedAt = new Date();
    const logId = await startRunLog(db, { source, startedAt });
    try {
      const result = await collect(db, { deadline, now: startedAt });
      // Só fecha o que sumiu se leu a listagem inteira.
      if (result.complete) await closeMissingListing(db, source, startedAt);
      await finishRunLog(db, logId, {
        status: result.complete ? "ok" : "timed_out",
        fetched: result.fetched,
        newJobs: result.newJobs,
      });
      checked += result.fetched;
      summary[source] = result;
    } catch (err) {
      await finishRunLog(db, logId, { status: "failed", error: errorMessage(err) });
      summary[source] = { error: errorMessage(err) };
    }
  }

  await refreshBoardStatus(db, new Date(), checked);
  return summary;
}
