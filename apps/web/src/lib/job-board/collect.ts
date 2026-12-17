import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import type { JobSource } from "@vippin/core/models/job-post";

import { checkJobBoardAlerts } from "./alerts";
import { startActorRun } from "./apify";
import { apifyWebhookUrl, enabledJobSources, freeSourceOrder } from "./config";
import { collectHimalayas, collectYtJobs, type FreeSourceResult } from "./free-sources";
import { finishRunLog, failStaleRuns, lastOkRunStart, startRunLog } from "./runs";
import { APIFY_SOURCES, isApifySource } from "./sources/registry";
import { closeExpiredWindows, closeMissingListing, refreshBoardStatus } from "./store";

const FIRST_RUN_LOOKBACK_MS = 3 * 86_400_000;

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
 * Coleta do dia (cron às 07:00 de Brasília). Dispara primeiro os atores do
 * Apify (levam minutos; cada um avisa no webhook quando termina) e depois lê
 * as fontes grátis dentro do prazo. A triagem roda depois, em `after()`.
 */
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
  const secret = process.env.APIFY_WEBHOOK_SECRET;
  const webhookUrl = secret
    ? apifyWebhookUrl(
        {
          NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
          VERCEL_BRANCH_URL: process.env.VERCEL_BRANCH_URL,
          VERCEL_AUTOMATION_BYPASS_SECRET: process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
        },
        secret,
      )
    : null;
  for (const source of sources.filter(isApifySource)) {
    if (!token || !webhookUrl) {
      summary[source] = {
        error: "Apify não configurado (APIFY_TOKEN, APIFY_WEBHOOK_SECRET e NEXT_PUBLIC_SITE_URL ou VERCEL_BRANCH_URL).",
      };
      continue;
    }
    const lastOk = await lastOkRunStart(db, source);
    const runs = APIFY_SOURCES[source].runs({
      firstRun: !lastOk,
      since: lastOk ?? new Date(now.getTime() - FIRST_RUN_LOOKBACK_MS),
      now,
    });
    let started = 0;
    for (const run of runs) {
      try {
        const info = await startActorRun(run, webhookUrl);
        await startRunLog(db, { source, label: run.label, apifyRunId: info.id, startedAt: now });
        started++;
      } catch (err) {
        const id = await startRunLog(db, { source, label: run.label, startedAt: now });
        await finishRunLog(db, id, { status: "failed", error: errorMessage(err) });
      }
    }
    summary[source] = { started, total: runs.length };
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
