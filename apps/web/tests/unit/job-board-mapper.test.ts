// Mapeamento das linhas de `job_posts` e `job_board_status` (snake_case do
// banco) para o modelo da página. Sem banco.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  JOB_POST_COLUMNS,
  toJobBoardStatus,
  toJobPost,
  type JobPostRow,
} from "@vippin/supabase/infrastructure/supabase/job-board-mappers";

function row(overrides: Partial<JobPostRow> = {}): JobPostRow {
  return {
    id: "ytjobs-46947",
    source: "ytjobs",
    url: "https://ytjobs.co/job/46947",
    posted_at: "2026-11-23T00:00:00+00:00",
    first_seen: "2026-12-17T10:00:00+00:00",
    title: "Editor de vídeos longos de desafios esportivos",
    summary: "Resumo",
    pay_min_cents: 60000,
    pay_max_cents: 120000,
    pay_currency: "USD",
    pay_unit: "projeto",
    format: "Vídeo longo",
    niche: "Esportes",
    keywords: ["esportes", "youtube"],
    work_mode: "remota",
    city: "",
    job_type: "",
    location: "Qualquer país",
    beginner_ok: false,
    paid_trial: true,
    subscribers: 478000,
    avatar_url: "https://yt3.ggpht.com/a.jpg",
    employer_name: "Canal",
    lang: "en",
    origin: "gringa",
    is_good_pay: true,
    ...overrides,
  };
}

test("a consulta pede só as colunas liberadas ao browser", () => {
  // Bug evitado: `select *` falha com o privilégio por coluna de job_posts.
  const columns = JOB_POST_COLUMNS.split(",").map((c) => c.trim());
  assert.ok(!columns.includes("*"));
  for (const hidden of ["raw_text", "raw_title", "source_data", "triage", "visible", "is_open"]) {
    assert.ok(!columns.includes(hidden), hidden);
  }
  assert.deepEqual(columns.sort(), Object.keys(row()).sort());
});

test("vaga com pagamento vira o modelo da página", () => {
  const job = toJobPost(row());
  assert.equal(job.id, "ytjobs-46947");
  assert.equal(job.postedAt, "2026-11-23T00:00:00+00:00");
  assert.deepEqual(job.pay, { minCents: 60000, maxCents: 120000, currency: "USD", unit: "projeto" });
  assert.equal(job.isGoodPay, true);
  assert.equal(job.subscribers, 478000);
  assert.deepEqual(job.keywords, ["esportes", "youtube"]);
});

test("vaga sem pagamento fica a combinar", () => {
  const job = toJobPost(row({ pay_min_cents: null, pay_max_cents: null, pay_currency: null, pay_unit: null }));
  assert.equal(job.pay, null);
});

test("bigint que chega como texto vira número", () => {
  const job = toJobPost(row({ pay_min_cents: "60000", pay_max_cents: "120000", subscribers: "478000" }));
  assert.equal(job.pay?.maxCents, 120000);
  assert.equal(job.subscribers, 478000);
});

test("status sem coleta ainda", () => {
  assert.deepEqual(toJobBoardStatus(null), { updatedAt: null, checked: 0, counts: {} });
  assert.deepEqual(toJobBoardStatus({ updated_at: "2026-12-17T10:12:00+00:00", checked: 1082, counts: { ytjobs: 314 } }), {
    updatedAt: "2026-12-17T10:12:00+00:00",
    checked: 1082,
    counts: { ytjobs: 314 },
  });
});
