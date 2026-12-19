// Regras das vagas de edição de vídeo (sem banco). Cada caso vem das regras
// do SME Vagas ("Regras depois da IA" e "Paga bem"): a IA não decide nada
// daqui, então estas funções são a garantia.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  GOOD_PAY_FLOOR_USD,
  POST_OPEN_DAYS,
  avatarFor,
  buildBoardFields,
  detectLang,
  formatPayLabel,
  isGoodPay,
  jobClosesAt,
  jobOrigin,
  openToBrazil,
  resolvePay,
  safeHttpsUrl,
} from "@vippin/core/domain/job-board";
import type { JobPay, JobTriage, RawJob } from "@vippin/core/models/job-post";

const usd = (min: number, max: number, unit: JobPay["unit"]): JobPay => ({
  minCents: min * 100,
  maxCents: max * 100,
  currency: "USD",
  unit,
});

function triage(overrides: Partial<JobTriage> = {}): JobTriage {
  return {
    keep: true,
    titlePt: "Editor de vídeos longos",
    summaryPt: "Edição de 4 vídeos por mês.",
    unit: null,
    payMin: null,
    payMax: null,
    format: "Vídeo longo",
    niche: "Games",
    keywords: ["edição", "youtube"],
    beginnerOk: false,
    paidTrial: false,
    workMode: "remota",
    city: "",
    openToBrazil: true,
    ...overrides,
  };
}

function raw(overrides: Partial<RawJob> = {}): RawJob {
  return {
    id: "ytjobs-1",
    source: "ytjobs",
    url: "https://ytjobs.co/job/1",
    postedAt: "2026-12-10T00:00:00.000Z",
    rawTitle: "Video editor",
    rawText: "We are looking for a video editor for our gaming channel.",
    ...overrides,
  };
}

// ── Paga bem ───────────────────────────────────────────────────────────────

test("Paga bem: os pisos do SME por período", () => {
  assert.deepEqual(GOOD_PAY_FLOOR_USD, {
    hora: 20,
    semana: 375,
    mês: 1500,
    ano: 18000,
    vídeo: 100,
    projeto: 300,
  });
});

test("Paga bem: 100 por vídeo passa, 99 não", () => {
  assert.equal(isGoodPay(usd(100, 100, "vídeo")), true);
  assert.equal(isGoodPay(usd(99, 99, "vídeo")), false);
});

test("Paga bem: 1.499 por mês não passa, 1.500 passa", () => {
  assert.equal(isGoodPay(usd(1499, 1499, "mês")), false);
  assert.equal(isGoodPay(usd(1500, 1500, "mês")), true);
});

test("Paga bem: compara o máximo da faixa", () => {
  assert.equal(isGoodPay(usd(200, 300, "projeto")), true);
  assert.equal(isGoodPay(usd(200, 299, "projeto")), false);
});

test("Paga bem: só dólar, sem conversão", () => {
  assert.equal(isGoodPay({ minCents: 900000, maxCents: 900000, currency: "BRL", unit: "mês" }), false);
  assert.equal(isGoodPay({ minCents: 900000, maxCents: 900000, currency: "EUR", unit: "mês" }), false);
});

test("Paga bem: período desconhecido ou sem valor nunca passa", () => {
  assert.equal(isGoodPay(usd(5000, 5000, null)), false);
  assert.equal(isGoodPay(null), false);
});

// ── Pagamento como publicado ──────────────────────────────────────────────

test("pagamento: o da fonte ganha do lido pela IA", () => {
  const source: JobPay = { minCents: 300000, maxCents: 310000, currency: "BRL", unit: "mês" };
  assert.deepEqual(resolvePay(source, triage({ payMin: 50, payMax: 80, unit: "vídeo" })), source);
});

test("pagamento: sem valor na fonte, usa o da IA em dólar", () => {
  assert.deepEqual(resolvePay(null, triage({ payMin: 50, payMax: 80, unit: "vídeo" })), usd(50, 80, "vídeo"));
});

test("pagamento: a IA com um valor só vira faixa de um valor", () => {
  assert.deepEqual(resolvePay(undefined, triage({ payMin: null, payMax: 120, unit: "vídeo" })), usd(120, 120, "vídeo"));
});

test("pagamento: fonte sem período herda o período lido pela IA", () => {
  const source: JobPay = { minCents: 60000, maxCents: 120000, currency: "USD", unit: null };
  assert.deepEqual(resolvePay(source, triage({ unit: "projeto" })), usd(600, 1200, "projeto"));
});

test("pagamento: sem nada, fica a combinar", () => {
  assert.equal(resolvePay(null, triage()), null);
  assert.equal(formatPayLabel(null), "Valor a combinar");
});

test("rótulo do pagamento em números inteiros, como no SME", () => {
  assert.equal(formatPayLabel(usd(600, 1200, "projeto")), "US$ 600–1.200 por projeto");
  assert.equal(
    formatPayLabel({ minCents: 300000, maxCents: 310000, currency: "BRL", unit: "mês" }),
    "R$ 3.000–3.100 por mês",
  );
  assert.equal(formatPayLabel(usd(100, 100, "vídeo")), "US$ 100 por vídeo");
  assert.equal(formatPayLabel(usd(25, 25, null)), "US$ 25");
  assert.equal(formatPayLabel({ minCents: 4000, maxCents: 4000, currency: "GBP", unit: "hora" }), "£ 40 por hora");
});

// ── Aberta ao Brasil ──────────────────────────────────────────────────────

test("aberta ao Brasil: a fonte restringe o país com \"Só ...\"", () => {
  assert.equal(openToBrazil("Só Estados Unidos", true), false);
  assert.equal(openToBrazil("Só Portugal", true), false);
});

test("aberta ao Brasil: a IA marca residência ou presencial fora", () => {
  assert.equal(openToBrazil("Qualquer país", false), false);
});

test("aberta ao Brasil: remota sem restrição e presencial no Brasil ficam", () => {
  assert.equal(openToBrazil("Qualquer país", true), true);
  assert.equal(openToBrazil("Aceita Brasil", true), true);
  assert.equal(openToBrazil(undefined, true), true);
});

// ── Idioma e origem ───────────────────────────────────────────────────────

test("idioma pelas palavras comuns", () => {
  assert.equal(detectLang("We are looking for a video editor for our gaming channel"), "en");
  assert.equal(detectLang("Procuramos editor de vídeo para canal no YouTube, com experiência em cortes"), "pt");
  assert.equal(detectLang("Buscamos editor de video para nuestro canal, con experiencia en edición"), "es");
  assert.equal(detectLang("Nous cherchons un monteur vidéo pour notre chaîne, avec une expérience"), "fr");
  assert.equal(detectLang("Wir suchen einen Videoeditor für unseren Kanal und die Shorts"), "de");
  assert.equal(detectLang("Video editor"), "en");
});

test("origem: português é brasileira, menos \"Só Portugal\"", () => {
  assert.equal(jobOrigin({ lang: "pt", location: "Aceita Brasil", currency: null }), "brasileira");
  assert.equal(jobOrigin({ lang: "pt", location: "Só Portugal", currency: "EUR" }), "gringa");
});

test("origem: pagamento em reais é brasileira mesmo em inglês", () => {
  assert.equal(jobOrigin({ lang: "en", location: undefined, currency: "BRL" }), "brasileira");
  assert.equal(jobOrigin({ lang: "en", location: undefined, currency: "USD" }), "gringa");
});

// ── Links e fotos ─────────────────────────────────────────────────────────

test("só https entra como link ou foto", () => {
  assert.equal(safeHttpsUrl("https://ytjobs.co/job/1"), "https://ytjobs.co/job/1");
  assert.equal(safeHttpsUrl("http://exemplo.com/a.png"), null);
  assert.equal(safeHttpsUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpsUrl("não é url"), null);
  assert.equal(safeHttpsUrl(undefined), null);
});

test("vaga do X fica sem foto (quem posta costuma ser perfil de vagas)", () => {
  assert.equal(avatarFor("x", "https://pbs.twimg.com/a.jpg"), null);
  assert.equal(avatarFor("ytjobs", "https://yt3.ggpht.com/a.jpg"), "https://yt3.ggpht.com/a.jpg");
});

// ── Abertura ──────────────────────────────────────────────────────────────

test("fonte por janela fecha 21 dias depois do post", () => {
  assert.equal(POST_OPEN_DAYS, 21);
  for (const source of ["linkedin", "indeed", "x", "reddit"] as const) {
    assert.equal(jobClosesAt(source, "2026-12-01T10:00:00.000Z")?.toISOString(), "2026-12-22T10:00:00.000Z", source);
  }
});

test("listagem completa não tem prazo: fecha quando some da fonte", () => {
  assert.equal(jobClosesAt("ytjobs", "2026-12-01T10:00:00.000Z"), null);
  assert.equal(jobClosesAt("himalayas", "2026-12-01T10:00:00.000Z"), null);
});

// ── Campos da página ──────────────────────────────────────────────────────

test("vaga descartada pela IA não fica visível", () => {
  assert.equal(buildBoardFields(raw(), triage({ keep: false })).visible, false);
});

test("vaga fechada ao Brasil não fica visível", () => {
  assert.equal(buildBoardFields(raw({ location: "Só Estados Unidos" }), triage()).visible, false);
  assert.equal(buildBoardFields(raw(), triage({ openToBrazil: false })).visible, false);
});

test("campos derivados de uma vaga boa", () => {
  const fields = buildBoardFields(
    raw({
      source: "ytjobs",
      pay: { minCents: 60000, maxCents: 120000, currency: "USD", unit: "projeto" },
      location: "Qualquer país",
      employer: { name: "Canal X", avatar: "https://yt3.ggpht.com/a.jpg", subscribers: 478000 },
    }),
    triage({ paidTrial: true, keywords: ["Edição", "edição", " YouTube "] }),
  );
  assert.equal(fields.visible, true);
  assert.equal(fields.title, "Editor de vídeos longos");
  assert.equal(fields.lang, "en");
  assert.equal(fields.origin, "gringa");
  assert.equal(fields.payMaxCents, 120000);
  assert.equal(fields.payUnit, "projeto");
  assert.equal(fields.isGoodPay, true);
  assert.equal(fields.paidTrial, true);
  assert.equal(fields.avatarUrl, "https://yt3.ggpht.com/a.jpg");
  assert.equal(fields.employerName, "Canal X");
  assert.equal(fields.subscribers, 478000);
  assert.deepEqual(fields.keywords, ["edição", "youtube"]);
});

test("título e resumo respeitam os limites do banco", () => {
  const fields = buildBoardFields(raw(), triage({ titlePt: "a".repeat(80), summaryPt: "b".repeat(300) }));
  assert.equal(fields.title.length, 60);
  assert.equal(fields.summary.length, 220);
});
