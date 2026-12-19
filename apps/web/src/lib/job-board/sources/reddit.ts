import type { RawJob } from "@vippin/core/models/job-post";
import { MIN_POST_CHARS } from "@vippin/core/domain/job-board";

import { RAW_TEXT_MAX, RAW_TITLE_MAX, clip, toIso } from "../text";
import type { ApifySourceRun } from "./apify-run";
import { EDITING_POST } from "./editing";

/**
 * Lê o Reddit sem navegador e cobra por post (execução vazia é grátis). O
 * trudax/reddit-scraper-lite, usado até 19/12, abria cada post num navegador
 * (~26 s por post) e estourava os 5 min; este trouxe 39 posts em 65 s.
 */
export const REDDIT_ACTOR = "automation-lab~reddit-scraper";

/**
 * Em r/forhire a busca já corta boa parte dos [For Hire]; o `redditToJob`
 * descarta o resto. Os subreddits de edição vão pela listagem.
 */
const URLS = [
  "https://www.reddit.com/r/forhire/search/?q=hiring%20video%20editor&restrict_sr=1&sort=new",
  "https://www.reddit.com/r/HireAVideoEditor/new/",
  "https://www.reddit.com/r/VideoEditingRequests/new/",
];

/** Posts por fonte em cada coleta. */
const MAX_POSTS_PER_SOURCE = 30;
/** Folga na data de corte para não perder post publicado durante a coleta anterior. */
const SINCE_OVERLAP_MS = 2 * 3600 * 1000;
/** Teto da janela: sem coleta `ok` a coleta manda 7 dias, e um timeout repetiria isso sempre. */
const MAX_WINDOW_MS = 3 * 86_400_000;

export interface RedditInput {
  urls: string[];
  sort: "new";
  postedAfter: string;
  maxPostsPerSource: number;
  includeComments: false;
  includeNsfw: false;
  deduplicatePosts: true;
  [key: string]: unknown;
}

export interface RedditPost {
  id?: string;
  type?: string;
  title?: string;
  author?: string;
  subreddit?: string;
  createdAt?: string;
  url?: string;
  permalink?: string;
  selfText?: string;
}

/** `since`: início da última coleta `ok` do Reddit; a janela vai até 3 dias. */
export function redditRun({ since, now }: { since: Date; now: Date }): ApifySourceRun<RedditInput> {
  const after = Math.max(since.getTime() - SINCE_OVERLAP_MS, now.getTime() - MAX_WINDOW_MS);
  return {
    source: "reddit",
    actorId: REDDIT_ACTOR,
    label: "r/forhire, r/HireAVideoEditor, r/VideoEditingRequests",
    input: {
      urls: URLS,
      sort: "new",
      postedAfter: new Date(after).toISOString(),
      maxPostsPerSource: MAX_POSTS_PER_SOURCE,
      includeComments: false,
      includeNsfw: false,
      deduplicatePosts: true,
    },
    options: {
      timeoutSecs: 300,
      memoryMbytes: 256,
      maxItems: URLS.length * MAX_POSTS_PER_SOURCE,
      maxTotalChargeUsd: 0.15,
    },
  };
}

export function redditToJob(post: RedditPost): RawJob | null {
  if (post?.type !== "post") return null;
  const title = post.title?.trim() ?? "";
  const body = post.selfText?.trim() ?? "";
  const community = (post.subreddit ?? "").replace(/^r\//, "");
  if (/\[for hire\]/i.test(title)) return null;
  if (community.toLowerCase() === "forhire" && !(/\[hiring\]/i.test(title) && EDITING_POST.test(title))) return null;
  if (`${title} ${body}`.length < MIN_POST_CHARS) return null;
  const id = post.id?.replace(/^t3_/, "");
  const postedAt = toIso(post.createdAt);
  const url = [post.permalink, post.url].find((u) => u?.startsWith("https://www.reddit.com/"));
  if (!id || !postedAt || !url) return null;
  return {
    id: `reddit-${id}`,
    source: "reddit",
    url,
    postedAt,
    rawTitle: clip(title, RAW_TITLE_MAX),
    rawText: clip(body || title, RAW_TEXT_MAX),
    employer: { name: post.author ? `u/${post.author}` : undefined },
    hints: community ? [`r/${community}`] : [],
  };
}
