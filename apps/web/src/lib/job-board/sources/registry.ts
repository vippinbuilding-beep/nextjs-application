import type { JobSource, RawJob } from "@vippin/core/models/job-post";

import type { ApifySourceRun } from "./apify-run";
import { indeedRuns, indeedToJob, type IndeedJob } from "./indeed";
import { linkedinRuns, linkedinToJob, type LinkedinJob } from "./linkedin";
import { redditRun, redditToJob, type RedditPost } from "./reddit";
import { xRuns, xToJob, type XTweet } from "./x";

export type ApifyJobSource = Extract<JobSource, "linkedin" | "indeed" | "x" | "reddit">;

export interface ApifyRunContext {
  /** Nenhuma coleta `ok` da fonte ainda: janela maior. */
  firstRun: boolean;
  /** Início da última coleta `ok` (ou 3 dias atrás). */
  since: Date;
  now: Date;
}

/** Fontes do Apify: as execuções do dia e como cada item vira vaga. */
export const APIFY_SOURCES: Record<
  ApifyJobSource,
  { runs(ctx: ApifyRunContext): ApifySourceRun[]; toJob(item: unknown): RawJob | null }
> = {
  linkedin: { runs: (ctx) => linkedinRuns(ctx), toJob: (item) => linkedinToJob(item as LinkedinJob) },
  indeed: { runs: (ctx) => indeedRuns(ctx), toJob: (item) => indeedToJob(item as IndeedJob) },
  x: { runs: (ctx) => xRuns(ctx), toJob: (item) => xToJob(item as XTweet) },
  reddit: { runs: (ctx) => [redditRun(ctx)], toJob: (item) => redditToJob(item as RedditPost) },
};

export function isApifySource(source: string): source is ApifyJobSource {
  return source in APIFY_SOURCES;
}
