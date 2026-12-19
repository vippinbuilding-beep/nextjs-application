import type { ApifySourceRun } from "./sources/apify-run";

/**
 * Cliente mínimo da API REST do Apify (sem SDK). O token vai no cabeçalho,
 * nunca na URL, para não aparecer em log.
 */
const API = "https://api.apify.com/v2";
const REQUEST_TIMEOUT_MS = 30_000;

export interface ApifyRunInfo {
  id: string;
  actId: string;
  status: string;
  statusMessage?: string | null;
  defaultDatasetId: string;
  usageTotalUsd?: number | null;
  startedAt?: string | null;
  finishedAt?: string | null;
}

const WEBHOOK_EVENTS = ["ACTOR.RUN.SUCCEEDED", "ACTOR.RUN.FAILED", "ACTOR.RUN.TIMED_OUT", "ACTOR.RUN.ABORTED"];

function token(): string {
  const value = process.env.APIFY_TOKEN;
  if (!value) throw new Error("APIFY_TOKEN não configurado.");
  return value;
}

async function apifyFetch(url: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message = (body as { error?: { message?: string } } | null)?.error?.message ?? text.slice(0, 200);
    throw new Error(`Apify ${response.status}: ${message}`);
  }
  return body;
}

/** Dispara o ator com os tetos da execução e um webhook ad hoc para quando terminar. */
export async function startActorRun(run: ApifySourceRun, webhookUrl: string): Promise<ApifyRunInfo> {
  const webhooks = Buffer.from(JSON.stringify([{ eventTypes: WEBHOOK_EVENTS, requestUrl: webhookUrl }])).toString(
    "base64",
  );
  const params = new URLSearchParams({
    timeout: String(run.options.timeoutSecs),
    memory: String(run.options.memoryMbytes),
    maxItems: String(run.options.maxItems),
    maxTotalChargeUsd: String(run.options.maxTotalChargeUsd),
    webhooks,
  });
  const body = await apifyFetch(`${API}/acts/${run.actorId}/runs?${params}`, {
    method: "POST",
    body: JSON.stringify(run.input),
  });
  return (body as { data: ApifyRunInfo }).data;
}

export async function getActorRun(runId: string): Promise<ApifyRunInfo> {
  const body = await apifyFetch(`${API}/actor-runs/${encodeURIComponent(runId)}`);
  return (body as { data: ApifyRunInfo }).data;
}

export async function getDatasetItems(datasetId: string, limit: number): Promise<unknown[]> {
  const params = new URLSearchParams({ clean: "true", format: "json", limit: String(limit) });
  const body = await apifyFetch(`${API}/datasets/${encodeURIComponent(datasetId)}/items?${params}`);
  return Array.isArray(body) ? body : [];
}

export type JobRunStatus = "ok" | "failed" | "timed_out";

/** `null`: a execução ainda não terminou. O timeout ainda tem dataset (parcial). */
export function mapApifyStatus(status: string): JobRunStatus | null {
  switch (status) {
    case "SUCCEEDED":
      return "ok";
    case "TIMED-OUT":
      return "timed_out";
    case "FAILED":
    case "ABORTED":
      return "failed";
    default:
      return null;
  }
}
