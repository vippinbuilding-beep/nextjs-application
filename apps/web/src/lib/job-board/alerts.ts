import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { sendDiscordMessage } from "@/lib/alerts/discord";
import { JOB_SOURCES } from "@vippin/core/domain/job-board";
import type { JobSource } from "@vippin/core/models/job-post";

import { jobBoardAlerts } from "./alert-rules";

function sourceLabel(source: string): string {
  return JOB_SOURCES[source as JobSource]?.label ?? source;
}

/**
 * No começo da coleta diária: confere os 2 dias anteriores e avisa o time no
 * Discord (canal de ops). Depois guarda o total de hoje para a comparação de
 * amanhã. Nunca quebra a coleta.
 */
export async function checkJobBoardAlerts(db: SupabaseClient, now: Date): Promise<void> {
  try {
    const [{ data: status }, { data: runs }] = await Promise.all([
      db.from("job_board_status").select("counts, daily_visible").eq("id", 1).maybeSingle(),
      db
        .from("job_source_runs")
        .select("source, status, started_at")
        .gte("started_at", new Date(now.getTime() - 2 * 86_400_000).toISOString())
        .limit(500),
    ]);
    const visibleNow = Object.values((status?.counts ?? {}) as Record<string, unknown>)
      .map(Number)
      .filter(Number.isFinite)
      .reduce((sum, n) => sum + n, 0);
    const alerts = jobBoardAlerts({
      now,
      runs: (runs ?? []).map((run) => ({
        source: run.source as string,
        status: run.status as string,
        startedAt: run.started_at as string,
      })),
      visibleNow,
      visibleBefore: (status?.daily_visible as number | null) ?? null,
    });

    const lines: string[] = [];
    if (alerts.failedSources.length > 0) {
      lines.push(`Fonte sem coleta boa há 2 dias: ${alerts.failedSources.map(sourceLabel).join(", ")}.`);
    }
    if (alerts.drop) {
      lines.push(`Vagas visíveis caíram de ${alerts.drop.before} para ${alerts.drop.now} desde ontem.`);
    }
    if (lines.length > 0) {
      await sendDiscordMessage("ops", `**Vagas de edição de vídeo**\n${lines.join("\n")}\nVer no dashboard: /vagas`);
    }

    await db.from("job_board_status").update({ daily_visible: visibleNow }).eq("id", 1);
  } catch (err) {
    console.error("[job-board] alerta", err instanceof Error ? err.message : err);
  }
}
