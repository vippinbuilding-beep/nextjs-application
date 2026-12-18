import { JOB_SOURCES } from "@vippin/core/domain/job-board";
import type { JobSource } from "@vippin/core/models/job-post";
import { Card, CardContent, CardHeader, CardTitle } from "@vippin/ui/card";
import { StatCard } from "@vippin/ui/stat-card";

import { loadJobBoardMonitor, type MonitorRun } from "@/lib/admin/job-board-monitor";

import { JobBoardActionsForm } from "./job-board-actions-form";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = {
  queued: "Na fila",
  running: "Rodando",
  ok: "Ok",
  failed: "Falhou",
  timed_out: "Tempo esgotado",
};

function sourceLabel(source: string): string {
  if (source === "triage") return "Triagem (IA)";
  return JOB_SOURCES[source as JobSource]?.label ?? source;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

function duration(run: MonitorRun): string {
  if (!run.finishedAt) return "—";
  const seconds = Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

function usd(value: number | null): string {
  return value == null ? "—" : `US$ ${value.toFixed(value < 1 ? 4 : 2)}`;
}

/** Fontes cuja última execução falhou e a anterior (do dia antes) também. */
function failingSources(runs: MonitorRun[]): Set<string> {
  const bySource = new Map<string, MonitorRun[]>();
  for (const run of runs) {
    if (run.source === "triage" || run.status === "running" || run.status === "queued") continue;
    bySource.set(run.source, [...(bySource.get(run.source) ?? []), run]);
  }
  const failing = new Set<string>();
  for (const [source, list] of bySource) {
    const days = new Map<string, boolean>();
    for (const run of list) {
      const day = run.startedAt.slice(0, 10);
      days.set(day, (days.get(day) ?? false) || run.status === "ok" || run.status === "timed_out");
    }
    const recent = [...days.entries()].sort(([a], [b]) => b.localeCompare(a)).slice(0, 2);
    if (recent.length === 2 && recent.every(([, good]) => !good)) failing.add(source);
  }
  return failing;
}

export default async function VagasMonitorPage() {
  const data = await loadJobBoardMonitor();
  const failing = failingSources(data.runs);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Vagas de edição de vídeo</h1>
        <p className="text-muted-foreground text-sm">
          Coleta diária às 07:00 (Brasília), triagem pela IA e áreas com a página ligada.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Visíveis agora" value={data.visible.toLocaleString("pt-BR")} />
        <StatCard label="Pendentes de triagem" value={data.triage.pending.toLocaleString("pt-BR")} />
        <StatCard label="Triadas hoje" value={data.triage.triagedToday.toLocaleString("pt-BR")} />
        <StatCard label="Custo da IA no mês" value={usd(data.triage.monthCostUsd)} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ações</CardTitle>
        </CardHeader>
        <CardContent>
          <JobBoardActionsForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Funil de hoje</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="grid grid-cols-2 gap-3 md:grid-cols-6">
            {data.funnel.map((step) => (
              <li key={step.label} className="flex flex-col gap-1">
                <span className="text-muted-foreground text-xs font-medium">{step.label}</span>
                <span className="text-xl font-semibold">{step.value.toLocaleString("pt-BR")}</span>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Execuções dos últimos 7 dias</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {failing.size > 0 && (
            <p className="text-destructive mb-3 text-sm font-medium" role="alert">
              Sem coleta boa há 2 dias: {[...failing].map(sourceLabel).join(", ")}.
            </p>
          )}
          {data.runs.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nenhuma execução ainda.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-muted-foreground text-xs">
                <tr>
                  <th className="py-2 pr-3 font-medium">Início</th>
                  <th className="py-2 pr-3 font-medium">Fonte</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Lidas</th>
                  <th className="py-2 pr-3 font-medium">Novas</th>
                  <th className="py-2 pr-3 font-medium">Duração</th>
                  <th className="py-2 pr-3 font-medium">Custo</th>
                  <th className="py-2 font-medium">Erro</th>
                </tr>
              </thead>
              <tbody>
                {data.runs.map((run) => (
                  <tr key={run.id} className="border-border border-t align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">{formatDate(run.startedAt)}</td>
                    <td className={`py-2 pr-3 ${failing.has(run.source) ? "text-destructive font-semibold" : ""}`}>
                      {sourceLabel(run.source)}
                      {run.label && <span className="text-muted-foreground block text-xs">{run.label}</span>}
                    </td>
                    <td className={`py-2 pr-3 ${run.status === "failed" ? "text-destructive" : ""}`}>
                      {STATUS_LABELS[run.status] ?? run.status}
                    </td>
                    <td className="py-2 pr-3">{run.fetched}</td>
                    <td className="py-2 pr-3">{run.newJobs}</td>
                    <td className="py-2 pr-3">{duration(run)}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{usd(run.costUsd)}</td>
                    <td className="text-muted-foreground max-w-xs py-2 text-xs break-words">{run.error ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Triagem com 3 falhas</CardTitle>
        </CardHeader>
        <CardContent>
          {data.triage.failed.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nenhuma vaga travada na triagem.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {data.triage.failed.map((job) => (
                <li key={job.id}>
                  <span className="text-muted-foreground">{sourceLabel(job.source)}:</span> {job.title}
                  <span className="text-muted-foreground"> (sem resposta válida da IA em 3 tentativas)</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Áreas com a página ligada</CardTitle>
        </CardHeader>
        <CardContent>
          {data.areas.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Nenhuma ainda. Ligue pela ficha do criador em Usuários.
            </p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {data.areas.map((area) => (
                <li key={area.areaId}>
                  <strong>{area.areaName}</strong>
                  {area.creatorSlug ? ` (@${area.creatorSlug})` : ""}, ligada em {formatDate(area.enabledAt)}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
