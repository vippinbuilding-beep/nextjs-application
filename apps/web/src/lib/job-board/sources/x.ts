import type { RawJob } from "@vippin/core/models/job-post";
import { MIN_POST_CHARS } from "@vippin/core/domain/job-board";

import { RAW_TEXT_MAX, RAW_TITLE_MAX, clip, toIso } from "../text";
import type { ApifySourceRun } from "./apify-run";

export const X_ACTOR = "kaitoeasyapi~twitter-x-data-tweet-scraper-pay-per-result-cheapest";

/**
 * Uma execução por busca (como no SME): no plano grátis o ator devolve no
 * máximo 50 posts por execução, então juntar as frases numa execução só
 * cortava o resultado. As frases em OR cabem numa busca só.
 */
const EN_QUERIES = [
  "from:videoeditjobs",
  '"hiring a video editor"',
  'hiring "video editor"',
  '"looking for a video editor"',
  '"need a video editor" OR "need an editor"',
  '"video editor needed"',
  "#hiring editor",
  '"youtube editor" (hiring OR looking OR need)',
];

const PT_QUERIES = [
  '"procuro editor de vídeo" OR "procuro editor de video" OR "procuro um editor"',
  '"preciso de editor de vídeo" OR "preciso de um editor"',
  '"contratando editor" OR "vaga para editor" OR "vaga de editor" OR "contrata-se editor"',
  '"editor de vídeo" (procuro OR preciso OR contrato OR vaga OR contratando)',
  '"busco editor" OR "procurando editor de vídeo" OR "editor de vídeo freelancer"',
];

/** Posts por página: o teto do ator no plano grátis. */
export const X_PAGE_SIZE = 50;
/** Páginas por busca em cada coleta (teto de gasto: 13 buscas × 4 × 50 posts). */
export const X_MAX_PAGES = 4;
/** Folga na data de corte para não perder post publicado durante a coleta anterior. */
const SINCE_OVERLAP_S = 2 * 3600;
/** A primeira coleta (e o teto de qualquer janela) olha 7 dias. */
const MAX_WINDOW_S = 7 * 86_400;

export interface XInput {
  searchTerms: string[];
  lang: "en" | "pt";
  maxItems: number;
  queryType: "Latest";
  since_time: string;
  [key: string]: unknown;
}

export interface XTweet {
  type?: string;
  id: string;
  url?: string;
  text?: string;
  createdAt?: string;
  isReply?: boolean;
  isRetweet?: boolean;
  author?: { userName?: string; name?: string };
}

function searchTerm(query: string, since: number, until: number): string {
  return `${query} since_time:${since} until_time:${until} -filter:replies -filter:retweets`;
}

function xRun(lang: "en" | "pt", query: string, since: number, until: number, page: number): ApifySourceRun<XInput> {
  return {
    source: "x",
    actorId: X_ACTOR,
    label: `${lang}: ${query}${page > 1 ? ` (página ${page})` : ""}`,
    input: {
      searchTerms: [searchTerm(query, since, until)],
      lang,
      maxItems: X_PAGE_SIZE,
      queryType: "Latest",
      since_time: String(since),
    },
    options: { timeoutSecs: 300, memoryMbytes: 256, maxItems: X_PAGE_SIZE, maxTotalChargeUsd: 0.05, page },
  };
}

/**
 * Primeira página de cada busca. A janela vai da última coleta `ok` (com 2 h
 * de folga) até agora; a primeira coleta olha 7 dias.
 */
export function xRuns({ firstRun, since, now }: { firstRun: boolean; since: Date; now: Date }): ApifySourceRun<XInput>[] {
  const until = Math.floor(now.getTime() / 1000);
  const oldest = until - MAX_WINDOW_S;
  const sinceS = firstRun ? oldest : Math.max(oldest, Math.floor(since.getTime() / 1000) - SINCE_OVERLAP_S);
  return [
    ...EN_QUERIES.map((q) => xRun("en", q, sinceS, until, 1)),
    ...PT_QUERIES.map((q) => xRun("pt", q, sinceS, until, 1)),
  ];
}

/**
 * Página seguinte da busca: enquanto a página vem cheia, busca de novo até o
 * post mais antigo que veio, sem passar do início da janela nem de
 * `X_MAX_PAGES`. `null`: a busca acabou.
 */
export function xNextPage(run: ApifySourceRun, items: unknown[]): ApifySourceRun<XInput> | null {
  const input = run.input as XInput;
  const page = run.options.page ?? 1;
  if (page >= X_MAX_PAGES || items.length < X_PAGE_SIZE) return null;
  const term = input.searchTerms?.[0] ?? "";
  const match = /^(.*) since_time:(\d+) until_time:(\d+) -filter:replies -filter:retweets$/.exec(term);
  if (!match) return null;
  const [, query, sinceRaw, untilRaw] = match;
  const since = Number(sinceRaw);
  const times = (items as XTweet[])
    .map((tweet) => Date.parse(tweet?.createdAt ?? ""))
    .filter(Number.isFinite)
    .map((ms) => Math.floor(ms / 1000));
  if (times.length === 0) return null;
  const oldest = Math.min(...times);
  // Sem avançar (tudo no mesmo segundo) ou já no início da janela: acabou.
  if (oldest <= since || oldest >= Number(untilRaw)) return null;
  return xRun(input.lang, query!, since, oldest, page + 1);
}

const SELF_PROMOTION = [
  "dms open",
  "dm open",
  "dm me for",
  "hire me",
  "my portfolio",
  "available for work",
  "available for hire",
  "commissions open",
  "open for commissions",
  "meu portfólio",
  "meu portfolio",
  "faço edição",
  "faço edições",
  "estou disponível",
  "estou disponivel",
  "comissões",
  "chama na dm",
  "tags:",
];

/** Editor oferecendo o próprio trabalho, não alguém contratando. */
export function isSelfPromotion(text: string): boolean {
  const lower = text.toLowerCase();
  return SELF_PROMOTION.some((phrase) => lower.includes(phrase));
}

export function xToJob(tweet: XTweet): RawJob | null {
  const text = tweet?.text?.trim() ?? "";
  if (!tweet?.id || tweet.type && tweet.type !== "tweet") return null;
  if (tweet.isRetweet || tweet.isReply || /^RT[\s:@]/.test(text)) return null;
  if (text.length < MIN_POST_CHARS || isSelfPromotion(text)) return null;
  const postedAt = toIso(tweet.createdAt);
  const userName = tweet.author?.userName;
  const url = tweet.url?.startsWith("https://")
    ? tweet.url
    : userName
      ? `https://x.com/${userName}/status/${tweet.id}`
      : null;
  if (!postedAt || !url) return null;
  return {
    id: `x-${tweet.id}`,
    source: "x",
    url,
    postedAt,
    rawTitle: clip(text.split("\n")[0]!.slice(0, 120), RAW_TITLE_MAX),
    rawText: clip(text, RAW_TEXT_MAX),
    // Sem foto: quem posta costuma ser perfil de vagas (a página mostra o logo do X).
    employer: { name: tweet.author?.name },
    hints: userName ? [`@${userName}`] : [],
  };
}
