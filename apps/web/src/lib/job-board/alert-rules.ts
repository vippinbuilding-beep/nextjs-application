/** Regras do alerta do time sobre a coleta de vagas (puras, testadas). */

const DAY_MS = 86_400_000;
const GOOD = new Set(["ok", "timed_out"]);

export interface AlertRun {
  source: string;
  status: string;
  startedAt: string;
}

export interface JobBoardAlerts {
  /** Fontes que tiveram execução nos 2 últimos dias e nenhuma deu certo. */
  failedSources: string[];
  /** Visíveis caíram mais da metade desde a última coleta diária. */
  drop: { before: number; now: number } | null;
}

export function jobBoardAlerts(args: {
  now: Date;
  runs: readonly AlertRun[];
  visibleNow: number;
  visibleBefore: number | null;
}): JobBoardAlerts {
  const now = args.now.getTime();
  // Por fonte: [dia atual (0–24 h), dia anterior (24–48 h)] → teve execução / teve uma boa.
  const days = new Map<string, { ran: [boolean, boolean]; good: [boolean, boolean] }>();
  for (const run of args.runs) {
    if (run.source === "triage" || run.status === "running" || run.status === "queued") continue;
    const age = now - Date.parse(run.startedAt);
    if (!(age >= 0 && age < 2 * DAY_MS)) continue;
    const day = age < DAY_MS ? 0 : 1;
    const entry = days.get(run.source) ?? { ran: [false, false], good: [false, false] };
    entry.ran[day] = true;
    if (GOOD.has(run.status)) entry.good[day] = true;
    days.set(run.source, entry);
  }
  const failedSources = [...days.entries()]
    .filter(([, d]) => d.ran[0] && d.ran[1] && !d.good[0] && !d.good[1])
    .map(([source]) => source)
    .sort();

  const before = args.visibleBefore;
  const drop = before && before > 0 && args.visibleNow < before / 2 ? { before, now: args.visibleNow } : null;
  return { failedSources, drop };
}
