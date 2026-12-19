// `toJob` de cada fonte das vagas (sem rede). As fixtures de YT Jobs e
// Himalayas são respostas reais de 17/12/2026, recortadas e sem nomes de
// pessoas; as do Apify seguem o formato de saída documentado de cada ator.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { himalayasToJob } from "@/lib/job-board/sources/himalayas";
import { indeedRuns, indeedToJob } from "@/lib/job-board/sources/indeed";
import { linkedinRuns, linkedinToJob, parseLinkedinSalary } from "@/lib/job-board/sources/linkedin";
import { redditRun, redditToJob } from "@/lib/job-board/sources/reddit";
import { X_MAX_PAGES, X_PAGE_SIZE, isSelfPromotion, xNextPage, xRuns, xToJob } from "@/lib/job-board/sources/x";
import { isYtJobsVideoEditing, ytjobsToJob } from "@/lib/job-board/sources/ytjobs";
import { htmlToText } from "@/lib/job-board/text";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fixture = (name: string): any =>
  JSON.parse(readFileSync(new URL(`./fixtures/job-board/${name}.json`, import.meta.url), "utf8"));

const NOW = new Date("2026-12-17T10:00:00.000Z");

// ── Texto ──────────────────────────────────────────────────────────────────

test("HTML vira texto com quebras e entidades resolvidas", () => {
  assert.equal(
    htmlToText("<h3>About</h3><p>Premiere &amp; After Effects</p><ul><li>2 videos</li><li>Shorts</li></ul>"),
    "About\nPremiere & After Effects\n- 2 videos\n- Shorts",
  );
  assert.equal(htmlToText("Base salary &#x24;250-300k&nbsp;per year"), "Base salary $250-300k per year");
  assert.equal(htmlToText("<script>alert(1)</script>Olá"), "Olá");
});

// ── YT Jobs ────────────────────────────────────────────────────────────────

test("YT Jobs: só a área de edição de vídeo (functionalArea 1)", () => {
  const { listPage } = fixture("ytjobs");
  assert.deepEqual(
    listPage.data.filter(isYtJobsVideoEditing).map((j: { id: string }) => j.id),
    ["47836", "47812"],
  );
});

test("YT Jobs: lista + detalhe viram a vaga, pagamento por projeto em dólar", () => {
  const { listPage, detail } = fixture("ytjobs");
  const job = ytjobsToJob(listPage.data[0], detail);
  assert.ok(job);
  assert.equal(job.id, "ytjobs-47836");
  assert.equal(job.url, "https://ytjobs.co/job/47836");
  assert.equal(job.postedAt, "2026-12-17T12:00:00.000Z");
  assert.deepEqual(job.pay, { minCents: 80000, maxCents: 170000, currency: "USD", unit: "projeto" });
  assert.equal(job.location, "Qualquer país");
  assert.equal(job.employer?.name, "Canal de Culinária");
  assert.equal(job.employer?.subscribers, 69900);
  assert.equal(job.jobType, "Por projeto");
  assert.match(job.rawText, /storytelling editor/);
  assert.match(job.rawText, /- Premiere Pro & After Effects/);
  assert.ok(job.hints?.includes("Vlog"));
});

test("YT Jobs: tempo integral é salário anual; presencial leva a cidade", () => {
  const { listPage, detail } = fixture("ytjobs");
  const job = ytjobsToJob(listPage.data[2], { ...detail, id: "47812", jobType: "3" });
  assert.ok(job);
  assert.equal(job.pay?.unit, "ano");
  assert.equal(job.pay?.maxCents, 3000000);
  assert.equal(job.location, "Miami, FL, US");
  assert.equal(job.jobType, "Tempo integral");
});

test("YT Jobs: sem valor publicado fica sem pagamento", () => {
  const { listPage, detail } = fixture("ytjobs");
  const job = ytjobsToJob({ ...listPage.data[0], minSalary: null, maxSalary: null }, detail);
  assert.equal(job?.pay, null);
});

test("YT Jobs: um lado só da faixa vira valor único", () => {
  const { listPage, detail } = fixture("ytjobs");
  const job = ytjobsToJob({ ...listPage.data[0], minSalary: 100, maxSalary: null }, detail);
  assert.deepEqual(job?.pay, { minCents: 10000, maxCents: 10000, currency: "USD", unit: "projeto" });
});

// ── Himalayas ──────────────────────────────────────────────────────────────

test("Himalayas: país restrito vira \"Só ...\" (a regra tira do ar)", () => {
  const [restricted] = fixture("himalayas").jobs;
  const job = himalayasToJob(restricted, NOW);
  assert.ok(job);
  assert.equal(job.location, "Só Philippines");
  assert.equal(job.id, "himalayas-remote-va-photo-and-video-editor");
});

test("Himalayas: sem restrição é qualquer país, com salário anual em dólar", () => {
  const [, open] = fixture("himalayas").jobs;
  const job = himalayasToJob(open, NOW);
  assert.ok(job);
  assert.equal(job.location, "Qualquer país");
  assert.deepEqual(job.pay, { minCents: 4000000, maxCents: 5500000, currency: "USD", unit: "ano" });
  assert.equal(job.url, "https://himalayas.app/companies/exemplo/jobs/youtube-video-editor");
  assert.equal(job.postedAt, new Date(open.pubDate * 1000).toISOString());
});

test("Himalayas: aceita o Brasil na lista de países", () => {
  const jobs = fixture("himalayas").jobs;
  const job = himalayasToJob(jobs[3], NOW);
  assert.equal(job?.location, "Aceita Brasil");
  assert.equal(job?.pay?.unit, "mês");
});

test("Himalayas: vaga que não é de edição fica de fora", () => {
  const jobs = fixture("himalayas").jobs;
  assert.equal(himalayasToJob(jobs[2], NOW), null);
});

test("Himalayas: vaga vencida vem marcada como expirada", () => {
  const [, open] = fixture("himalayas").jobs;
  const job = himalayasToJob({ ...open, expiryDate: Math.floor(NOW.getTime() / 1000) - 60 }, NOW);
  assert.equal(job?.expired, true);
});

// ── LinkedIn ───────────────────────────────────────────────────────────────

test("LinkedIn: faixa salarial do texto, na moeda publicada", () => {
  assert.deepEqual(parseLinkedinSalary("R$3,000.00/mo - R$3,100.00/mo"), {
    minCents: 300000,
    maxCents: 310000,
    currency: "BRL",
    unit: "mês",
  });
  assert.deepEqual(parseLinkedinSalary("$25.00/hr - $35.00/hr"), {
    minCents: 2500,
    maxCents: 3500,
    currency: "USD",
    unit: "hora",
  });
  assert.deepEqual(parseLinkedinSalary("$60,000.00/yr"), {
    minCents: 6000000,
    maxCents: 6000000,
    currency: "USD",
    unit: "ano",
  });
  assert.equal(parseLinkedinSalary(undefined), null);
  assert.equal(parseLinkedinSalary("Competitive"), null);
});

test("LinkedIn: vaga no Brasil aceita o Brasil; título precisa ser de edição", () => {
  // Bug: o ator manda `postedDate` com hora ("2026-12-14T00:00:00.000Z") e a
  // leitura só aceitava a data pura; as 500 vagas da coleta eram descartadas.
  // A fixture agora é uma resposta real do ator (dataset de 17/12/2026).
  const [br, remote, other] = fixture("linkedin");
  const job = linkedinToJob(br);
  assert.ok(job);
  assert.equal(job.id, "linkedin-4500340994");
  assert.equal(job.location, "Aceita Brasil");
  assert.equal(job.employer?.name, "Economart Atacadista");
  assert.equal(job.postedAt, "2026-12-14T12:00:00.000Z");
  assert.ok(job.hints?.includes("Belo Horizonte, Minas Gerais, Brazil"));
  // Bug: o `description` do ator gruda as linhas ("Sobre a vagaNo Economart");
  // o texto sai do `descriptionHtml`, que tem as quebras.
  assert.ok(job.rawText.startsWith("Sobre a vaga"));
  assert.ok(!job.rawText.includes("vagaNo"), job.rawText.slice(0, 80));
  assert.equal(linkedinToJob(remote)?.postedAt, "2026-12-16T12:00:00.000Z");
  assert.equal(linkedinToJob({ ...remote, location: "Latin America" })?.location, "América Latina");
  assert.equal(linkedinToJob(other), null, "Designer Gráfico não é vaga de edição");
});

const HOURS = (h: number) => new Date(NOW.getTime() - h * 3600 * 1000);

test("LinkedIn: 5 buscas no Brasil e 3 na América Latina; primeira coleta olha 7 dias", () => {
  const first = linkedinRuns({ firstRun: true, since: HOURS(168), now: NOW });
  assert.equal(first.length, 8);
  assert.equal(first.filter((r) => r.input.location === "Brazil").length, 5);
  assert.equal(first.filter((r) => r.input.location === "Latin America").length, 3);
  assert.ok(first.every((r) => r.input.datePosted === "r604800"));
  assert.ok(linkedinRuns({ firstRun: false, since: HOURS(10), now: NOW }).every((r) => r.input.datePosted === "r86400"));
  // Última coleta boa há mais de um dia: a semana inteira.
  assert.ok(linkedinRuns({ firstRun: false, since: HOURS(30), now: NOW }).every((r) => r.input.datePosted === "r604800"));
});

// ── Indeed ─────────────────────────────────────────────────────────────────

test("Indeed: Brasil aceita o Brasil, com salário mensal em reais", () => {
  const [br] = fixture("indeed");
  const job = indeedToJob(br);
  assert.ok(job);
  assert.equal(job.id, "indeed-5e5dafc2a80c214d");
  assert.equal(job.location, "Aceita Brasil");
  assert.deepEqual(job.pay, { minCents: 250000, maxCents: 320000, currency: "BRL", unit: "mês" });
  assert.equal(job.jobType, "Full-time");
  assert.ok(job.hints?.includes("Hybrid work"));
});

test("Indeed: fora do Brasil leva o país; expirada vem marcada", () => {
  const [, us, expired] = fixture("indeed");
  assert.equal(indeedToJob(us)?.location, "United States");
  assert.equal(indeedToJob(us)?.pay?.unit, "hora");
  assert.equal(indeedToJob(expired)?.expired, true);
});

test("Indeed: 4 buscas no Brasil e remotas em US, UK, CA e AU", () => {
  const runs = indeedRuns({ firstRun: false, since: HOURS(10), now: NOW });
  assert.equal(runs.filter((r) => r.input.country === "br").length, 4);
  for (const country of ["us", "uk", "ca", "au"]) {
    assert.ok(runs.some((r) => r.input.country === country && r.input.location === "remote"), country);
  }
  assert.ok(runs.every((r) => r.input.datePosted === "1"), "duas coletas por dia: 1 dia");
  const window = (since: Date) => indeedRuns({ firstRun: false, since, now: NOW })[0]!.input.datePosted;
  assert.equal(window(HOURS(30)), "3");
  assert.equal(window(HOURS(100)), "14");
  assert.ok(indeedRuns({ firstRun: true, since: HOURS(168), now: NOW }).every((r) => r.input.datePosted === "14"));
});

// ── X ──────────────────────────────────────────────────────────────────────

test("X: post de contratação vira vaga sem foto", () => {
  const [hiring] = fixture("x");
  const job = xToJob(hiring);
  assert.ok(job);
  assert.equal(job.id, "x-1868000000000000001");
  assert.equal(job.postedAt, "2026-12-15T09:30:41.000Z");
  assert.equal(job.url, "https://x.com/vagas_exemplo/status/1868000000000000001");
  assert.equal(job.employer?.avatar, undefined);
});

test("X: descarta autopromoção, post curto e retweet", () => {
  const [, selfPromo, short, retweet] = fixture("x");
  assert.equal(isSelfPromotion(selfPromo.text), true);
  assert.equal(xToJob(selfPromo), null);
  assert.equal(xToJob(short), null);
  assert.equal(xToJob(retweet), null);
});

const NOW_S = Math.floor(NOW.getTime() / 1000);

test("X: uma execução por busca, página de 50, da última coleta (com 2 h de folga) até agora", () => {
  const runs = xRuns({ firstRun: false, since: HOURS(10), now: NOW });
  assert.equal(runs.filter((r) => r.input.lang === "en").length, 8);
  assert.equal(runs.filter((r) => r.input.lang === "pt").length, 5);
  for (const run of runs) {
    assert.equal(run.input.searchTerms.length, 1);
    assert.equal(run.input.maxItems, X_PAGE_SIZE);
    assert.equal(run.options.page, 1);
    assert.equal(run.input.since_time, String(NOW_S - 12 * 3600));
    assert.match(run.input.searchTerms[0]!, new RegExp(` since_time:${NOW_S - 12 * 3600} until_time:${NOW_S} -filter:replies -filter:retweets$`));
  }
});

test("X: primeira coleta (e coleta atrasada) olha no máximo 7 dias", () => {
  const first = xRuns({ firstRun: true, since: NOW, now: NOW });
  assert.ok(first.every((r) => r.input.since_time === String(NOW_S - 7 * 86_400)));
  const late = xRuns({ firstRun: false, since: HOURS(24 * 30), now: NOW });
  assert.ok(late.every((r) => r.input.since_time === String(NOW_S - 7 * 86_400)));
});

const tweetsAt = (count: number, oldestS: number) =>
  Array.from({ length: count }, (_, i) => ({ id: String(i), createdAt: new Date((oldestS + i * 60) * 1000).toISOString() }));

test("X: página cheia busca de novo até o post mais antigo", () => {
  const [first] = xRuns({ firstRun: false, since: HOURS(10), now: NOW });
  const oldest = NOW_S - 3600;
  const next = xNextPage(first!, tweetsAt(X_PAGE_SIZE, oldest));
  assert.ok(next);
  assert.equal(next.options.page, 2);
  assert.equal(next.input.lang, first!.input.lang);
  assert.equal(next.input.since_time, first!.input.since_time);
  assert.equal(
    next.input.searchTerms[0],
    first!.input.searchTerms[0]!.replace(`until_time:${NOW_S}`, `until_time:${oldest}`),
  );
  assert.match(next.label, /página 2/);
});

test("X: para com página incompleta, no início da janela ou no teto de páginas", () => {
  const [first] = xRuns({ firstRun: false, since: HOURS(10), now: NOW });
  const since = Number(first!.input.since_time);
  assert.equal(xNextPage(first!, tweetsAt(X_PAGE_SIZE - 1, NOW_S - 3600)), null, "página incompleta");
  assert.equal(xNextPage(first!, tweetsAt(X_PAGE_SIZE, since - 60)), null, "chegou ao início da janela");
  const last = { ...first!, options: { ...first!.options, page: X_MAX_PAGES } };
  assert.equal(xNextPage(last, tweetsAt(X_PAGE_SIZE, NOW_S - 3600)), null, "teto de páginas");
  assert.equal(xNextPage(first!, Array.from({ length: X_PAGE_SIZE }, () => ({}))), null, "sem data");
});

// ── Reddit ─────────────────────────────────────────────────────────────────

test("Reddit: r/forhire só com [Hiring] e palavra de edição", () => {
  const [hiring, forHire, webDev, videoSub, comment] = fixture("reddit");
  const job = redditToJob(hiring);
  assert.ok(job);
  assert.equal(job.id, "reddit-1hx0001");
  assert.equal(job.rawTitle, "[Hiring] Video editor for YouTube Shorts - $40 per short");
  assert.equal(redditToJob(forHire), null);
  assert.equal(redditToJob(webDev), null);
  assert.equal(redditToJob(videoSub)?.id, "reddit-1hx0004");
  assert.equal(redditToJob(comment), null);
});

test("Reddit: entrada sem comentários, sem comunidade, com teto e só posts novos", () => {
  // Bug do SME: o ator baixava comentários por padrão e as execuções
  // terminavam em timeout (e cobravam o tempo de máquina).
  const since = new Date("2026-12-16T08:00:00.000Z");
  const run = redditRun({ since, now: new Date("2026-12-17T10:00:00.000Z") });
  assert.equal(run.input.skipComments, true);
  assert.equal(run.input.maxComments, 0);
  assert.equal(run.input.skipCommunity, true);
  assert.equal(run.input.skipUserPosts, true);
  assert.equal(run.input.includeMediaLinks, false);
  assert.equal(run.input.postDateLimit, "2026-12-16T06:00:00.000Z");
  assert.ok(run.input.maxItems <= 150);
  assert.equal(run.input.startUrls.length, 3);
  assert.ok(run.input.startUrls.every((u: { url: string }) => u.url.startsWith("https://www.reddit.com/r/")));
  assert.equal(run.options.timeoutSecs, 300);
  assert.ok(run.options.maxTotalChargeUsd > 0 && run.options.maxTotalChargeUsd <= 0.5);
});

test("Reddit: só listagens /new/, sem URL de busca", () => {
  // Em 19/12 a URL de busca de r/forhire virou busca web no ator: ~100 s para
  // achar 7 posts, cada um aberto numa página (~28 s), e a execução estourou
  // os 5 min sem chegar a r/VideoEditingRequests.
  const run = redditRun({ since: new Date("2026-12-19T08:00:00.000Z"), now: new Date("2026-12-19T18:00:00.000Z") });
  for (const { url } of run.input.startUrls) {
    assert.doesNotMatch(url, /\/search/);
    assert.match(url, /^https:\/\/www\.reddit\.com\/r\/[A-Za-z]+\/new\/$/);
  }
  assert.ok(run.input.startUrls.some((u: { url: string }) => u.url.includes("/r/forhire/")));
  assert.ok(run.input.maxPostCount <= 30);
});

test("Reddit: a janela nunca passa de 3 dias", () => {
  // Sem coleta `ok`, a coleta manda 7 dias atrás; um timeout repetia isso para sempre.
  const now = new Date("2026-12-19T18:00:00.000Z");
  const run = redditRun({ since: new Date("2026-12-12T18:00:00.000Z"), now });
  assert.equal(run.input.postDateLimit, "2026-12-16T18:00:00.000Z");
});
