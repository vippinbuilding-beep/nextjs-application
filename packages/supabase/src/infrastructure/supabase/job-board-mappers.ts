import type {
  JobBoardStatus,
  JobFormat,
  JobLang,
  JobOrigin,
  JobPayUnit,
  JobPost,
  JobSource,
  JobWorkMode,
} from "@vippin/core/models/job-post";

/**
 * Colunas que o browser pode ler em `job_posts` (privilégio por coluna em
 * `20270111_job_posts.sql`). `select *` falha: liste sempre estas.
 */
export const JOB_POST_COLUMNS =
  "id, source, url, posted_at, first_seen, title, summary, pay_min_cents, pay_max_cents, pay_currency, pay_unit, format, niche, keywords, work_mode, city, job_type, location, beginner_ok, paid_trial, subscribers, avatar_url, employer_name, lang, origin, is_good_pay";

/** `bigint` pode chegar como texto pelo PostgREST. */
type BigIntValue = number | string | null;

export type JobPostRow = {
  id: string;
  source: string;
  url: string;
  posted_at: string;
  first_seen: string;
  title: string | null;
  summary: string | null;
  pay_min_cents: BigIntValue;
  pay_max_cents: BigIntValue;
  pay_currency: string | null;
  pay_unit: string | null;
  format: string | null;
  niche: string;
  keywords: string[] | null;
  work_mode: string | null;
  city: string;
  job_type: string;
  location: string;
  beginner_ok: boolean;
  paid_trial: boolean;
  subscribers: BigIntValue;
  avatar_url: string | null;
  employer_name: string;
  lang: string | null;
  origin: string | null;
  is_good_pay: boolean;
};

export type JobBoardStatusRow = {
  updated_at: string | null;
  checked: number;
  counts: Record<string, number> | null;
};

function toNumber(value: BigIntValue): number | null {
  if (value == null) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** A RLS só entrega vagas visíveis, que têm todos os campos (CHECK do banco). */
export function toJobPost(row: JobPostRow): JobPost {
  const min = toNumber(row.pay_min_cents);
  const max = toNumber(row.pay_max_cents);
  return {
    id: row.id,
    source: row.source as JobSource,
    url: row.url,
    postedAt: row.posted_at,
    firstSeen: row.first_seen,
    lang: (row.lang ?? "en") as JobLang,
    origin: (row.origin ?? "gringa") as JobOrigin,
    title: row.title ?? "",
    summary: row.summary ?? "",
    pay:
      min != null && max != null && row.pay_currency
        ? { minCents: min, maxCents: max, currency: row.pay_currency, unit: row.pay_unit as JobPayUnit | null }
        : null,
    format: (row.format ?? "Outro") as JobFormat,
    niche: row.niche,
    keywords: row.keywords ?? [],
    workMode: (row.work_mode ?? "remota") as JobWorkMode,
    city: row.city,
    jobType: row.job_type,
    location: row.location,
    beginnerOk: row.beginner_ok,
    paidTrial: row.paid_trial,
    subscribers: toNumber(row.subscribers),
    avatarUrl: row.avatar_url,
    employerName: row.employer_name,
    isGoodPay: row.is_good_pay,
  };
}

export function toJobBoardStatus(row: JobBoardStatusRow | null): JobBoardStatus {
  return {
    updatedAt: row?.updated_at ?? null,
    checked: row?.checked ?? 0,
    counts: (row?.counts ?? {}) as JobBoardStatus["counts"],
  };
}
