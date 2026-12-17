import type { RawJob } from "@vippin/core/models/job-post";
import { MIN_POST_CHARS } from "@vippin/core/domain/job-board";

import { RAW_TEXT_MAX, RAW_TITLE_MAX, clip, toIso } from "../text";
import type { ApifySourceRun } from "./apify-run";

export const X_ACTOR = "kaitoeasyapi~twitter-x-data-tweet-scraper-pay-per-result-cheapest";

const EN_TERMS = [
  "from:videoeditjobs",
  '"hiring a video editor"',
  '"looking for a video editor"',
  '"need a video editor"',
  '"hiring" "youtube editor"',
];

const PT_TERMS = [
  '"procuro editor de vídeo"',
  '"procuro editor de video"',
  '"preciso de um editor"',
  '"preciso de editor de vídeo"',
  '"contratando editor"',
  '"vaga para editor"',
  '"vaga de editor de vídeo"',
  '"busco editor"',
  '"procurando editor de vídeo"',
  '"contrata-se editor"',
  '"editor de vídeo freelancer"',
];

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

/** Uma busca em inglês e uma em português, só das últimas 26 h. */
export function xRuns({ now }: { now: Date }): ApifySourceRun<XInput>[] {
  const sinceTime = String(Math.floor(now.getTime() / 1000) - 26 * 3600);
  const run = (lang: "en" | "pt", terms: string[], maxItems: number): ApifySourceRun<XInput> => ({
    source: "x",
    actorId: X_ACTOR,
    label: `posts em ${lang}`,
    input: {
      searchTerms: terms.map((term) => `${term} since_time:${sinceTime} -filter:replies -filter:retweets`),
      lang,
      maxItems,
      queryType: "Latest",
      since_time: sinceTime,
    },
    options: { timeoutSecs: 300, memoryMbytes: 256, maxItems, maxTotalChargeUsd: 0.1 },
  });
  return [run("en", EN_TERMS, 300), run("pt", PT_TERMS, 150)];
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
