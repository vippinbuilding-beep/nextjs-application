// Filtros da página de vagas (sem banco): os mesmos do site do SME Vagas,
// rodando no navegador sobre a lista já carregada.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  EMPTY_JOB_FILTERS,
  countByFacet,
  filterJobs,
  hasActiveJobFilters,
  normalizeSearch,
  sortJobs,
} from "@vippin/core/domain/job-board";
import type { JobPost } from "@vippin/core/models/job-post";

const NOW = new Date("2026-12-17T12:00:00.000Z");

function job(overrides: Partial<JobPost> = {}): JobPost {
  return {
    id: "ytjobs-1",
    source: "ytjobs",
    url: "https://ytjobs.co/job/1",
    postedAt: "2026-12-10T00:00:00.000Z",
    firstSeen: "2026-12-10T00:00:00.000Z",
    lang: "en",
    origin: "gringa",
    title: "Editor de vídeos longos",
    summary: "Edição de 4 vídeos por mês.",
    pay: null,
    format: "Vídeo longo",
    niche: "Games",
    keywords: ["youtube", "games"],
    workMode: "remota",
    city: "",
    jobType: "",
    location: "Qualquer país",
    beginnerOk: false,
    paidTrial: false,
    subscribers: null,
    avatarUrl: null,
    employerName: "Canal X",
    isGoodPay: false,
    ...overrides,
  };
}

const ids = (jobs: JobPost[]) => jobs.map((j) => j.id);

test("busca ignora acento e maiúsculas", () => {
  assert.equal(normalizeSearch("  Edição de VÍDEO "), "edicao de video");
  const jobs = [job({ id: "a", title: "Editor de vídeo para Finanças" }), job({ id: "b", title: "Motion designer", niche: "Saúde" })];
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, query: "financas" }, NOW)), ["a"]);
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, query: "SAUDE" }, NOW)), ["b"]);
});

test("busca olha resumo, formato, empregador e palavras-chave da IA", () => {
  const jobs = [
    job({ id: "resumo", summary: "Cortes para podcast" }),
    job({ id: "formato", format: "Animação" }),
    job({ id: "empregador", employerName: "Estúdio Lua" }),
    job({ id: "chave", keywords: ["after effects"] }),
  ];
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, query: "podcast" }, NOW)), ["resumo"]);
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, query: "animacao" }, NOW)), ["formato"]);
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, query: "estudio lua" }, NOW)), ["empregador"]);
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, query: "after" }, NOW)), ["chave"]);
});

test("os selos se somam: a vaga precisa passar em todos", () => {
  const jobs = [
    job({ id: "bem-e-iniciante", isGoodPay: true, beginnerOk: true }),
    job({ id: "so-bem", isGoodPay: true }),
    job({ id: "so-iniciante", beginnerOk: true }),
  ];
  const filters = { ...EMPTY_JOB_FILTERS, badges: ["goodPay", "beginner"] as const };
  assert.deepEqual(ids(filterJobs(jobs, filters, NOW)), ["bem-e-iniciante"]);
});

test("novas 24h usa a primeira vez que a vaga apareceu", () => {
  const jobs = [
    job({ id: "nova", firstSeen: "2026-12-17T01:00:00.000Z", postedAt: "2026-12-01T00:00:00.000Z" }),
    job({ id: "velha", firstSeen: "2026-12-15T00:00:00.000Z" }),
  ];
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, badges: ["new24h"] }, NOW)), ["nova"]);
});

test("fonte, formato, origem, idioma e modalidade", () => {
  const jobs = [
    job({ id: "a", source: "linkedin", format: "Shorts", origin: "brasileira", lang: "pt", workMode: "presencial" }),
    job({ id: "b", source: "linkedin", format: "Shorts", origin: "brasileira", lang: "pt", workMode: "híbrida" }),
    job({ id: "c" }),
  ];
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, source: "linkedin" }, NOW)), ["a", "b"]);
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, format: "Shorts" }, NOW)), ["a", "b"]);
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, origin: "gringa" }, NOW)), ["c"]);
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, lang: "pt" }, NOW)), ["a", "b"]);
  // "Presencial ou híbrida" é uma opção só, como no SME.
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, workMode: "onsite" }, NOW)), ["a", "b"]);
  assert.deepEqual(ids(filterJobs(jobs, { ...EMPTY_JOB_FILTERS, workMode: "remote" }, NOW)), ["c"]);
});

test("ordena por mais recente ou pelo maior valor publicado", () => {
  const pay = (max: number) => ({ minCents: max, maxCents: max, currency: "USD", unit: "vídeo" as const });
  const jobs = [
    job({ id: "antiga-cara", postedAt: "2026-12-01T00:00:00.000Z", pay: pay(90000) }),
    job({ id: "nova-sem-valor", postedAt: "2026-12-16T00:00:00.000Z" }),
    job({ id: "meio-barata", postedAt: "2026-12-10T00:00:00.000Z", pay: pay(5000) }),
  ];
  assert.deepEqual(ids(sortJobs(jobs, "recent")), ["nova-sem-valor", "meio-barata", "antiga-cara"]);
  assert.deepEqual(ids(sortJobs(jobs, "pay")), ["antiga-cara", "meio-barata", "nova-sem-valor"]);
  assert.deepEqual(ids(jobs), ["antiga-cara", "nova-sem-valor", "meio-barata"], "não muda a lista original");
});

test("contagem por opção, para os seletores e as pílulas", () => {
  const jobs = [
    job({ id: "a", source: "linkedin", isGoodPay: true }),
    job({ id: "b", source: "linkedin" }),
    job({ id: "c", source: "reddit", paidTrial: true }),
  ];
  const counts = countByFacet(jobs, NOW);
  assert.deepEqual(counts.source, { linkedin: 2, reddit: 1 });
  assert.equal(counts.badges.goodPay, 1);
  assert.equal(counts.badges.paidTrial, 1);
  assert.equal(counts.badges.beginner, 0);
  assert.deepEqual(counts.format, { "Vídeo longo": 3 });
});

// ── Rota ──────────────────────────────────────────────────────────────────

test("caminho da página de vagas fica ao lado da agenda", async () => {
  const { memberJobsPath } = await import("@vippin/core/domain/job-board");
  assert.equal(memberJobsPath("ana"), "/@ana/membros/vagas");
});

// ── Textos do cartão ──────────────────────────────────────────────────────

test("idade da vaga em texto curto", async () => {
  const { formatJobAge } = await import("@vippin/core/domain/job-board");
  const now = new Date("2026-12-17T12:00:00.000Z");
  assert.equal(formatJobAge("2026-12-17T11:30:00.000Z", now), "agora há pouco");
  assert.equal(formatJobAge("2026-12-17T07:00:00.000Z", now), "há 5 h");
  assert.equal(formatJobAge("2026-12-16T06:00:00.000Z", now), "ontem");
  assert.equal(formatJobAge("2026-12-12T12:00:00.000Z", now), "há 5 dias");
  // Data no futuro (fuso da fonte) não vira "há -1 h".
  assert.equal(formatJobAge("2026-12-17T15:00:00.000Z", now), "agora há pouco");
  assert.equal(formatJobAge("não é data", now), "");
});

test("inscritos do canal em pt-BR", async () => {
  const { formatSubscribers } = await import("@vippin/core/domain/job-board");
  assert.equal(formatSubscribers(850), "850 inscritos");
  assert.equal(formatSubscribers(1), "1 inscrito");
  assert.equal(formatSubscribers(69_900), "69,9 mil inscritos");
  assert.equal(formatSubscribers(250_000), "250 mil inscritos");
  assert.equal(formatSubscribers(1_250_000), "1,3 mi inscritos");
  assert.equal(formatSubscribers(null), "");
  assert.equal(formatSubscribers(0), "");
});

test("hasActiveJobFilters: vazio e busca só com espaços não contam", () => {
  assert.equal(hasActiveJobFilters(EMPTY_JOB_FILTERS), false);
  assert.equal(hasActiveJobFilters({ ...EMPTY_JOB_FILTERS, query: "   " }), false);
  assert.equal(hasActiveJobFilters({ ...EMPTY_JOB_FILTERS, query: "shorts" }), true);
  assert.equal(hasActiveJobFilters({ ...EMPTY_JOB_FILTERS, source: "reddit" }), true);
  assert.equal(hasActiveJobFilters({ ...EMPTY_JOB_FILTERS, badges: ["goodPay"] }), true);
});
