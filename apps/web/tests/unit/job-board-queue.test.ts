// Fila das execuções do Apify: no plano grátis (`APIFY_FREE_TIER`) só 5
// execuções ao mesmo tempo; a coleta enfileira todas e cada webhook libera a
// próxima. Sem a variável, dispara tudo de uma vez. Sem banco.
import { test } from "node:test";
import assert from "node:assert/strict";

const { APIFY_FREE_TIER_CONCURRENCY, apifyMaxConcurrent, isApifyCapacityError, queuedRunRow, runFromQueuedRow, slotsToStart } =
  await import("@/lib/job-board/queue");
const { redditRun } = await import("@/lib/job-board/sources/reddit");
const { xNextPage, xRuns } = await import("@/lib/job-board/sources/x");

const NOW = new Date("2026-12-18T10:00:00.000Z");

test("APIFY_FREE_TIER ligado: até 5 execuções ao mesmo tempo", () => {
  assert.equal(APIFY_FREE_TIER_CONCURRENCY, 5);
  for (const value of ["true", "1", "TRUE", " yes "]) {
    assert.equal(apifyMaxConcurrent(value), 5, value);
  }
});

test("APIFY_FREE_TIER desligado ou ausente: sem limite (dispara todas as fontes)", () => {
  for (const value of [undefined, "", "false", "0", "no"]) {
    assert.equal(apifyMaxConcurrent(value), Number.POSITIVE_INFINITY, String(value));
  }
});

test("quantas disparar: o que falta para o limite, sem passar do que está na fila", () => {
  assert.equal(slotsToStart({ running: 0, queued: 21, limit: 5 }), 5);
  assert.equal(slotsToStart({ running: 3, queued: 21, limit: 5 }), 2);
  assert.equal(slotsToStart({ running: 5, queued: 21, limit: 5 }), 0);
  assert.equal(slotsToStart({ running: 7, queued: 21, limit: 5 }), 0, "corrida entre webhooks não dá negativo");
  assert.equal(slotsToStart({ running: 1, queued: 2, limit: 5 }), 2);
  assert.equal(slotsToStart({ running: 0, queued: 21, limit: Number.POSITIVE_INFINITY }), 21);
});

test("erro de limite do Apify (execuções ou memória) volta para a fila; outros erros não", () => {
  assert.equal(
    isApifyCapacityError(new Error("Apify 402: You have reached the limit of 5 concurrent Actor runs. Upgrade your plan.")),
    true,
  );
  assert.equal(
    isApifyCapacityError(new Error("Apify 402: By launching this job you will exceed the memory limit of 16384MB.")),
    true,
  );
  assert.equal(isApifyCapacityError(new Error("Apify 502: Bad Gateway")), false);
  assert.equal(isApifyCapacityError(new Error("Apify 402: Saldo insuficiente")), false);
  assert.equal(isApifyCapacityError("texto solto"), false);
});

test("a execução vai para a fila com ator, input e tetos, e volta igual", () => {
  const run = redditRun({ since: NOW, now: NOW });
  const row = queuedRunRow(run, NOW);
  assert.equal(row.status, "queued");
  assert.equal(row.source, "reddit");
  assert.equal(row.label, run.label);
  assert.equal(row.actor_id, run.actorId);
  assert.equal(row.started_at, NOW.toISOString());
  assert.deepEqual(runFromQueuedRow({ ...row, id: "r1" }), run);
});

test("linha da fila sem ator não vira execução", () => {
  const row = { ...queuedRunRow(redditRun({ since: NOW, now: NOW }), NOW), id: "r1", actor_id: null };
  assert.equal(runFromQueuedRow(row), null);
});

test("busca paginada do X guarda a página na fila (em run_options) e continua dela", () => {
  const [first] = xRuns({ firstRun: false, since: NOW, now: NOW });
  const tweets = Array.from({ length: 50 }, (_, i) => ({ createdAt: new Date(NOW.getTime() - (i + 1) * 60_000).toISOString() }));
  const page2 = xNextPage(first!, tweets)!;
  const back = runFromQueuedRow({ ...queuedRunRow(page2, NOW), id: "x2" })!;
  assert.equal(back.options.page, 2);
  assert.equal(xNextPage(back, tweets.map((t) => ({ createdAt: new Date(Date.parse(t.createdAt) - 3_600_000).toISOString() })))?.options.page, 3);
});
