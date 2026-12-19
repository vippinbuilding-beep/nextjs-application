// Coleta das vagas: cliente do Apify (com `fetch` falso, sem rede), plano do
// merge com o banco e conferência do webhook. Sem banco.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";

process.env.APIFY_TOKEN = "apify_api_teste";

import type { RawJob } from "@vippin/core/models/job-post";

const { getActorRun, getDatasetItems, mapApifyStatus, startActorRun } = await import("@/lib/job-board/apify");
const { planMerge, rawJobFromRow, toInsertRow } = await import("@/lib/job-board/merge");
const { enabledJobSources, isApifyWebhookAuthorized, apifyWebhookUrl } = await import("@/lib/job-board/config");
const { redditRun } = await import("@/lib/job-board/sources/reddit");

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: { data: {} } };
const realFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
});

const NOW = new Date("2026-12-17T10:00:00.000Z");

// ── Cliente do Apify ───────────────────────────────────────────────────────

test("dispara o ator com os tetos da execução e o webhook em base64", async () => {
  reply = { status: 201, body: { data: { id: "run1", status: "READY", actId: "a1", defaultDatasetId: "ds1" } } };
  const run = redditRun({ since: NOW, now: NOW });
  const info = await startActorRun(run, "https://vippin.test/api/webhooks/apify?secret=s");
  assert.equal(info.id, "run1");
  const call = calls[0]!;
  const url = new URL(call.url);
  assert.equal(url.pathname, "/v2/acts/automation-lab~reddit-scraper/runs");
  assert.equal(url.searchParams.get("timeout"), "300");
  assert.equal(url.searchParams.get("memory"), "256");
  assert.equal(url.searchParams.get("maxItems"), "90");
  assert.equal(url.searchParams.get("maxTotalChargeUsd"), "0.15");
  assert.equal(url.searchParams.get("token"), null, "token vai no cabeçalho, não na URL");
  assert.equal((call.init.headers as Record<string, string>).Authorization, "Bearer apify_api_teste");
  const webhooks = JSON.parse(Buffer.from(url.searchParams.get("webhooks")!, "base64").toString("utf8"));
  assert.equal(webhooks[0].requestUrl, "https://vippin.test/api/webhooks/apify?secret=s");
  assert.deepEqual(webhooks[0].eventTypes.sort(), [
    "ACTOR.RUN.ABORTED",
    "ACTOR.RUN.FAILED",
    "ACTOR.RUN.SUCCEEDED",
    "ACTOR.RUN.TIMED_OUT",
  ]);
  assert.deepEqual(JSON.parse(String(call.init.body)), run.input);
});

test("erro do Apify ao disparar vira exceção com a mensagem", async () => {
  reply = { status: 402, body: { error: { type: "not-enough-usage", message: "Saldo insuficiente" } } };
  await assert.rejects(() => startActorRun(redditRun({ since: NOW, now: NOW }), "https://x.test/w"), /Saldo insuficiente/);
});

test("lê a execução e os itens do dataset", async () => {
  reply = { status: 200, body: { data: { id: "run1", status: "SUCCEEDED", actId: "a1", defaultDatasetId: "ds1", usageTotalUsd: 0.012 } } };
  const run = await getActorRun("run1");
  assert.equal(run.usageTotalUsd, 0.012);
  assert.match(calls[0]!.url, /\/v2\/actor-runs\/run1$/);

  reply = { status: 200, body: [{ a: 1 }, { a: 2 }] };
  const items = await getDatasetItems("ds1", 500);
  assert.equal(items.length, 2);
  const url = new URL(calls[1]!.url);
  assert.equal(url.pathname, "/v2/datasets/ds1/items");
  assert.equal(url.searchParams.get("clean"), "true");
  assert.equal(url.searchParams.get("limit"), "500");
});

test("status do Apify vira o status do log; timeout ainda tem dataset", () => {
  assert.equal(mapApifyStatus("SUCCEEDED"), "ok");
  assert.equal(mapApifyStatus("TIMED-OUT"), "timed_out");
  assert.equal(mapApifyStatus("FAILED"), "failed");
  assert.equal(mapApifyStatus("ABORTED"), "failed");
  assert.equal(mapApifyStatus("RUNNING"), null);
  assert.equal(mapApifyStatus("TIMING-OUT"), null);
});

// ── Merge ──────────────────────────────────────────────────────────────────

function raw(overrides: Partial<RawJob> = {}): RawJob {
  return {
    id: "reddit-1",
    source: "reddit",
    url: "https://www.reddit.com/r/forhire/comments/1/",
    postedAt: "2026-12-16T05:00:00.000Z",
    rawTitle: "[Hiring] Video editor",
    rawText: "Looking for an editor to cut 10 shorts per week from podcast episodes.",
    ...overrides,
  };
}

test("vaga nova entra com first_seen e prazo da janela", () => {
  const plan = planMerge({ jobs: [raw()], existingIds: new Set(), now: NOW });
  assert.equal(plan.inserts.length, 1);
  const row = plan.inserts[0]!;
  assert.equal(row.first_seen, NOW.toISOString());
  assert.equal(row.closes_at, "2027-01-06T05:00:00.000Z");
  assert.equal(row.is_open, true);
  assert.deepEqual(plan.openIds, []);
});

test("vaga que já existe só é tocada: não volta para a triagem nem troca o texto", () => {
  // Bug evitado: reescrever a linha apagaria a triagem e a IA leria de novo.
  const plan = planMerge({ jobs: [raw({ rawText: "texto novo" })], existingIds: new Set(["reddit-1"]), now: NOW });
  assert.equal(plan.inserts.length, 0);
  assert.deepEqual(plan.openIds, ["reddit-1"]);
});

test("ids repetidos na mesma coleta entram uma vez só", () => {
  const plan = planMerge({ jobs: [raw(), raw()], existingIds: new Set(), now: NOW });
  assert.equal(plan.inserts.length, 1);
});

test("vaga expirada ou fora do prazo entra fechada", () => {
  const expired = planMerge({ jobs: [raw({ id: "indeed-1", source: "indeed", expired: true })], existingIds: new Set(["indeed-1"]), now: NOW });
  assert.deepEqual(expired.closedIds, ["indeed-1"]);
  const old = planMerge({ jobs: [raw({ postedAt: "2026-11-01T00:00:00.000Z" })], existingIds: new Set(), now: NOW });
  assert.equal(old.inserts[0]!.is_open, false);
});

test("listagem: ids vistos sem detalhe também são tocados", () => {
  const plan = planMerge({ jobs: [], seenIds: ["ytjobs-1", "ytjobs-2"], existingIds: new Set(["ytjobs-1"]), now: NOW });
  assert.deepEqual(plan.openIds, ["ytjobs-1"]);
  assert.equal(plan.inserts.length, 0);
});

test("a linha guarda o que a triagem precisa e volta a ser a vaga crua", () => {
  const job = raw({
    pay: { minCents: 4000, maxCents: 4000, currency: "USD", unit: "vídeo" },
    location: "Qualquer país",
    employer: { name: "u/alguem" },
    hints: ["r/forhire"],
    jobType: "",
  });
  const row = toInsertRow(job, NOW);
  assert.deepEqual(rawJobFromRow(row), job);
});

// ── Configuração ───────────────────────────────────────────────────────────

test("fontes ligadas vêm de JOBS_SOURCES; vazio liga todas", () => {
  assert.deepEqual(enabledJobSources(undefined), ["ytjobs", "himalayas", "linkedin", "indeed", "x", "reddit"]);
  assert.deepEqual(enabledJobSources("ytjobs, reddit,discord"), ["ytjobs", "reddit"]);
});

test("webhook do Apify só passa com o segredo certo", () => {
  assert.equal(isApifyWebhookAuthorized("certo", "certo"), true);
  assert.equal(isApifyWebhookAuthorized("errado", "certo"), false);
  assert.equal(isApifyWebhookAuthorized(null, "certo"), false);
  assert.equal(isApifyWebhookAuthorized("", ""), false, "sem segredo configurado, nada passa");
});

test("URL do webhook usa o site e leva o segredo", () => {
  assert.equal(
    apifyWebhookUrl({ NEXT_PUBLIC_SITE_URL: "https://vippin.com.br/" }, "abc"),
    "https://vippin.com.br/api/webhooks/apify?secret=abc",
  );
});

test("preview sem site: o webhook volta pelo endereço fixo da branch, com o bypass da proteção", () => {
  assert.equal(
    apifyWebhookUrl(
      { VERCEL_BRANCH_URL: "app-git-develop-time.vercel.app", VERCEL_AUTOMATION_BYPASS_SECRET: "b y/p" },
      "abc",
    ),
    "https://app-git-develop-time.vercel.app/api/webhooks/apify?secret=abc&x-vercel-protection-bypass=b%20y%2Fp",
  );
});

test("o site configurado tem prioridade sobre o endereço da branch", () => {
  assert.equal(
    apifyWebhookUrl({ NEXT_PUBLIC_SITE_URL: "https://vippin.com.br", VERCEL_BRANCH_URL: "app-git-main.vercel.app" }, "abc"),
    "https://vippin.com.br/api/webhooks/apify?secret=abc",
  );
});

test("sem site e sem endereço da branch, não há para onde o Apify voltar", () => {
  assert.equal(apifyWebhookUrl({}, "abc"), null);
});

// Bug: o YT Jobs lê o detalhe de cada vaga até o fim do prazo da coleta; como
// rodava antes, a Himalayas encontrava o prazo esgotado e nunca era lida.
test("fontes grátis: a Himalayas (uma listagem rápida) roda antes do YT Jobs", async () => {
  const { freeSourceOrder } = await import("@/lib/job-board/config");
  assert.deepEqual(freeSourceOrder(["ytjobs", "himalayas", "linkedin"]), ["himalayas", "ytjobs", "linkedin"]);
  assert.deepEqual(freeSourceOrder(["ytjobs"]), ["ytjobs"]);
});
