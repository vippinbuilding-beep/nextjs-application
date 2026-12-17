import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { JOBS_BOARD_PAGE, TRIAGE_MAX_ATTEMPTS, TRIAGE_PROMPT_VERSION } from "@vippin/core/domain/job-board";

/** Leituras do `/vagas` no dashboard (service role; só o servidor do admin). */

export interface MonitorRun {
  id: string;
  source: string;
  label: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  fetched: number;
  newJobs: number;
  error: string | null;
  costUsd: number | null;
}

export interface JobBoardMonitor {
  runs: MonitorRun[];
  triage: { pending: number; triagedToday: number; failed: { id: string; title: string; source: string }[]; monthCostUsd: number };
  funnel: { label: string; value: number }[];
  areas: { areaId: string; areaName: string; creatorSlug: string | null; enabledAt: string; enabledBy: string | null }[];
  visible: number;
}

function startOfDayBrt(now: Date): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
  return new Date(`${day}T03:00:00.000Z`);
}

export async function loadJobBoardMonitor(now = new Date()): Promise<JobBoardMonitor> {
  const db = createSupabaseAdminClient();
  const today = startOfDayBrt(now).toISOString();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const count = async (build: (q: ReturnType<typeof db.from>) => PromiseLike<{ count: number | null }>) =>
    (await build(db.from("job_posts"))).count ?? 0;
  const head = { count: "exact" as const, head: true };

  const [runsRes, costRes, failedRes, pagesRes, pending, triagedToday, keptToday, brazilToday, visibleToday, visible] =
    await Promise.all([
      db
        .from("job_source_runs")
        .select("id, source, label, status, started_at, finished_at, fetched, new_jobs, error, cost_usd")
        .gte("started_at", new Date(now.getTime() - 7 * 86_400_000).toISOString())
        .order("started_at", { ascending: false })
        .limit(300),
      db.from("job_source_runs").select("cost_usd").eq("source", "triage").gte("started_at", monthStart).limit(2000),
      db
        .from("job_posts")
        .select("id, raw_title, source")
        .eq("is_open", true)
        .gte("triage_attempts", TRIAGE_MAX_ATTEMPTS)
        .limit(20),
      db.from("member_area_pages").select("area_id, enabled_at, enabled_by, member_areas(name, creator_id)").eq("page", JOBS_BOARD_PAGE),
      count((q) =>
        q
          .select("id", head)
          .eq("is_open", true)
          .lt("triage_attempts", TRIAGE_MAX_ATTEMPTS)
          .or(`triage_version.is.null,triage_version.neq.${TRIAGE_PROMPT_VERSION}`),
      ),
      count((q) => q.select("id", head).gte("triaged_at", today)),
      count((q) => q.select("id", head).gte("triaged_at", today).eq("triage->>keep", "true")),
      count((q) =>
        q.select("id", head).gte("triaged_at", today).eq("triage->>keep", "true").eq("triage->>openToBrazil", "true"),
      ),
      count((q) => q.select("id", head).gte("first_seen", today).eq("visible", true)),
      count((q) => q.select("id", head).eq("visible", true).eq("is_open", true)),
    ]);

  const runs: MonitorRun[] = (runsRes.data ?? []).map((r) => ({
    id: r.id as string,
    source: r.source as string,
    label: (r.label as string) ?? "",
    status: r.status as string,
    startedAt: r.started_at as string,
    finishedAt: (r.finished_at as string | null) ?? null,
    fetched: (r.fetched as number) ?? 0,
    newJobs: (r.new_jobs as number) ?? 0,
    error: (r.error as string | null) ?? null,
    costUsd: r.cost_usd == null ? null : Number(r.cost_usd),
  }));
  const todayRuns = runs.filter((r) => r.source !== "triage" && r.startedAt >= today);

  // Donos das áreas: só o slug, para o link.
  const pages = (pagesRes.data ?? []) as unknown as {
    area_id: string;
    enabled_at: string;
    enabled_by: string | null;
    member_areas: { name: string; creator_id: string } | null;
  }[];
  const creatorIds = pages.map((p) => p.member_areas?.creator_id).filter((id): id is string => Boolean(id));
  const { data: profiles } = creatorIds.length
    ? await db.from("profiles").select("id, slug").in("id", creatorIds)
    : { data: [] as { id: string; slug: string | null }[] };
  const slugs = new Map((profiles ?? []).map((p) => [p.id as string, (p.slug as string | null) ?? null]));

  return {
    runs,
    triage: {
      pending,
      triagedToday,
      failed: (failedRes.data ?? []).map((r) => ({
        id: r.id as string,
        title: r.raw_title as string,
        source: r.source as string,
      })),
      monthCostUsd: (costRes.data ?? []).reduce((sum, r) => sum + Number(r.cost_usd ?? 0), 0),
    },
    funnel: [
      { label: "Coletadas", value: todayRuns.reduce((s, r) => s + r.fetched, 0) },
      { label: "Novas", value: todayRuns.reduce((s, r) => s + r.newJobs, 0) },
      { label: "Triadas", value: triagedToday },
      { label: "Edição de verdade (keep)", value: keptToday },
      { label: "Abertas ao Brasil", value: brazilToday },
      { label: "Visíveis", value: visibleToday },
    ],
    areas: pages.map((p) => ({
      areaId: p.area_id,
      areaName: p.member_areas?.name ?? "—",
      creatorSlug: p.member_areas ? (slugs.get(p.member_areas.creator_id) ?? null) : null,
      enabledAt: p.enabled_at,
      enabledBy: p.enabled_by,
    })),
    visible,
  };
}
