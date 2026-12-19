import type { RawJob } from "@vippin/core/models/job-post";
import { MIN_POST_CHARS } from "@vippin/core/domain/job-board";

import { RAW_TEXT_MAX, RAW_TITLE_MAX, clip, toIso } from "../text";
import type { ApifySourceRun } from "./apify-run";
import { EDITING_POST } from "./editing";

export const REDDIT_ACTOR = "trudax~reddit-scraper-lite";

/**
 * O ator cobra por resultado e o tempo de máquina (com proxy residencial) é
 * pago à parte. No SME ele baixava comentários por padrão e terminava em
 * timeout. Aqui: só listagens `/new/` (URL de busca vira busca web no ator e
 * abre post por post: em 19/12 isso estourou os 5 min), sem comentários, sem
 * comunidade, só posts depois da última coleta, e tetos na execução.
 * Em r/forhire vêm também os [For Hire]; o `redditToJob` descarta.
 */
const START_URLS = [
  "https://www.reddit.com/r/forhire/new/",
  "https://www.reddit.com/r/HireAVideoEditor/new/",
  "https://www.reddit.com/r/VideoEditingRequests/new/",
];

/** Folga na data de corte para não perder post publicado durante a coleta anterior. */
const SINCE_OVERLAP_MS = 2 * 3600 * 1000;
/** Teto da janela: sem coleta `ok` a coleta manda 7 dias, e um timeout repetiria isso sempre. */
const MAX_WINDOW_MS = 3 * 86_400_000;

export interface RedditInput {
  startUrls: { url: string }[];
  skipComments: true;
  maxComments: 0;
  skipCommunity: true;
  skipUserPosts: true;
  includeMediaLinks: false;
  includeNSFW: false;
  postDateLimit: string;
  maxPostCount: number;
  maxItems: number;
  scrollTimeout: number;
  navigationTimeout: number;
  maxRequestRetries: number;
  [key: string]: unknown;
}

export interface RedditPost {
  id?: string;
  parsedId?: string;
  url?: string;
  username?: string;
  title?: string;
  parsedCommunityName?: string;
  communityName?: string;
  body?: string;
  createdAt?: string;
  dataType?: string;
}

/** `since`: início da última coleta `ok` do Reddit; a janela vai até 3 dias. */
export function redditRun({ since, now }: { since: Date; now: Date }): ApifySourceRun<RedditInput> {
  const limit = Math.max(since.getTime() - SINCE_OVERLAP_MS, now.getTime() - MAX_WINDOW_MS);
  return {
    source: "reddit",
    actorId: REDDIT_ACTOR,
    label: "r/forhire, r/HireAVideoEditor, r/VideoEditingRequests",
    input: {
      startUrls: START_URLS.map((url) => ({ url })),
      skipComments: true,
      maxComments: 0,
      skipCommunity: true,
      skipUserPosts: true,
      includeMediaLinks: false,
      includeNSFW: false,
      postDateLimit: new Date(limit).toISOString(),
      maxPostCount: 30,
      maxItems: 120,
      scrollTimeout: 15,
      navigationTimeout: 30,
      maxRequestRetries: 2,
    },
    options: { timeoutSecs: 300, memoryMbytes: 1024, maxItems: 120, maxTotalChargeUsd: 0.3 },
  };
}

export function redditToJob(post: RedditPost): RawJob | null {
  if (post?.dataType !== "post") return null;
  const title = post.title?.trim() ?? "";
  const body = post.body?.trim() ?? "";
  const community = (post.parsedCommunityName ?? post.communityName?.replace(/^r\//, "") ?? "").toLowerCase();
  if (/\[for hire\]/i.test(title)) return null;
  if (community === "forhire" && !(/\[hiring\]/i.test(title) && EDITING_POST.test(title))) return null;
  if (`${title} ${body}`.length < MIN_POST_CHARS) return null;
  const id = post.parsedId ?? post.id?.replace(/^t3_/, "");
  const postedAt = toIso(post.createdAt);
  if (!id || !postedAt || !post.url?.startsWith("https://")) return null;
  return {
    id: `reddit-${id}`,
    source: "reddit",
    url: post.url,
    postedAt,
    rawTitle: clip(title, RAW_TITLE_MAX),
    rawText: clip(body || title, RAW_TEXT_MAX),
    employer: { name: post.username ? `u/${post.username}` : undefined },
    hints: community ? [`r/${post.parsedCommunityName ?? community}`] : [],
  };
}
