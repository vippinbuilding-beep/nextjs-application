// Alerta do time sobre a coleta de vagas: fonte que falhou 2 dias seguidos e
// queda de mais da metade das vagas visíveis de um dia para o outro.
import { test } from "node:test";
import assert from "node:assert/strict";

import { jobBoardAlerts } from "@/lib/job-board/alert-rules";

const NOW = new Date("2026-12-17T10:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

test("fonte sem nenhuma execução boa nos 2 últimos dias vira alerta", () => {
  const alerts = jobBoardAlerts({
    now: NOW,
    runs: [
      { source: "reddit", status: "failed", startedAt: hoursAgo(2) },
      { source: "reddit", status: "failed", startedAt: hoursAgo(26) },
      { source: "linkedin", status: "failed", startedAt: hoursAgo(2) },
      { source: "linkedin", status: "ok", startedAt: hoursAgo(2) },
      { source: "linkedin", status: "failed", startedAt: hoursAgo(26) },
    ],
    visibleNow: 300,
    visibleBefore: 310,
  });
  assert.deepEqual(alerts.failedSources, ["reddit"]);
  assert.equal(alerts.drop, null);
});

test("timeout guarda o parcial e não conta como falha; um dia só também não", () => {
  const alerts = jobBoardAlerts({
    now: NOW,
    runs: [
      { source: "reddit", status: "timed_out", startedAt: hoursAgo(2) },
      { source: "reddit", status: "failed", startedAt: hoursAgo(26) },
      { source: "x", status: "failed", startedAt: hoursAgo(2) },
    ],
    visibleNow: 300,
    visibleBefore: 300,
  });
  assert.deepEqual(alerts.failedSources, []);
});

test("triagem e execução ainda rodando não entram", () => {
  const alerts = jobBoardAlerts({
    now: NOW,
    runs: [
      { source: "triage", status: "failed", startedAt: hoursAgo(2) },
      { source: "triage", status: "failed", startedAt: hoursAgo(26) },
      { source: "x", status: "running", startedAt: hoursAgo(2) },
      { source: "x", status: "failed", startedAt: hoursAgo(26) },
    ],
    visibleNow: 300,
    visibleBefore: 300,
  });
  assert.deepEqual(alerts.failedSources, []);
});

test("busca ainda na fila do Apify não conta como falha", () => {
  const alerts = jobBoardAlerts({
    now: NOW,
    runs: [
      { source: "reddit", status: "queued", startedAt: hoursAgo(2) },
      { source: "reddit", status: "failed", startedAt: hoursAgo(26) },
    ],
    visibleNow: 300,
    visibleBefore: 300,
  });
  assert.deepEqual(alerts.failedSources, []);
});

test("queda de mais de 50% nas visíveis vira alerta", () => {
  assert.deepEqual(
    jobBoardAlerts({ now: NOW, runs: [], visibleNow: 140, visibleBefore: 300 }).drop,
    { before: 300, now: 140 },
  );
  assert.equal(jobBoardAlerts({ now: NOW, runs: [], visibleNow: 150, visibleBefore: 300 }).drop, null);
  assert.equal(jobBoardAlerts({ now: NOW, runs: [], visibleNow: 0, visibleBefore: 0 }).drop, null);
  assert.equal(jobBoardAlerts({ now: NOW, runs: [], visibleNow: 10, visibleBefore: null }).drop, null);
});
