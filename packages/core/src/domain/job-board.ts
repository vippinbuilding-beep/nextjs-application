import type {
  JobFormat,
  JobLang,
  JobOrigin,
  JobPay,
  JobPayUnit,
  JobPost,
  JobSource,
  JobTriage,
  JobWorkMode,
  RawJob,
} from "../models/job-post";

/**
 * Regras das vagas de edição de vídeo, baseadas no SME Vagas ("Regras depois
 * da IA" e "Paga bem"). A IA só lê e resume; o que entra na página, o selo
 * "Paga bem", o idioma e a origem são decididos aqui, com testes em
 * `apps/web/tests/unit/job-board-*.test.ts`.
 */

// ── Fontes ──────────────────────────────────────────────────────────────────

/**
 * `listing`: a fonte devolve todas as vagas abertas a cada coleta, então a
 * vaga fecha quando some dela. `window`: a busca só cobre os últimos dias,
 * então a vaga fica aberta por `POST_OPEN_DAYS` a partir do post.
 */
export type JobSourceKind = "listing" | "window";

export const JOB_SOURCES: Record<JobSource, { label: string; kind: JobSourceKind }> = {
  ytjobs: { label: "YT Jobs", kind: "listing" },
  himalayas: { label: "Himalayas", kind: "listing" },
  linkedin: { label: "LinkedIn", kind: "window" },
  indeed: { label: "Indeed", kind: "window" },
  x: { label: "X", kind: "window" },
  reddit: { label: "Reddit", kind: "window" },
};

export const JOB_SOURCE_IDS = Object.keys(JOB_SOURCES) as JobSource[];

// ── Listas fechadas (iguais aos CHECKs do banco) ────────────────────────────

export const JOB_FORMATS: readonly JobFormat[] = [
  "Vídeo longo",
  "Shorts",
  "Podcast",
  "Anúncios e UGC",
  "Documentário",
  "Animação",
  "Cortes e compilações",
  "Outro",
];

export const JOB_PAY_UNITS: readonly JobPayUnit[] = ["vídeo", "hora", "semana", "mês", "ano", "projeto"];

export const JOB_WORK_MODES: readonly JobWorkMode[] = ["remota", "presencial", "híbrida"];

export const JOB_LANGS: readonly JobLang[] = ["en", "pt", "es", "fr", "de"];

// ── Limites ─────────────────────────────────────────────────────────────────

/** Post de fonte por janela fica aberto por este tempo. */
export const POST_OPEN_DAYS = 21;
/** Texto mais curto que isso não vai para a IA. */
export const MIN_TEXT_FOR_TRIAGE = 40;
/** Post (X, Reddit) mais curto que isso é descartado na coleta. */
export const MIN_POST_CHARS = 60;
export const TRIAGE_BATCH_SIZE = 12;
export const TRIAGE_PARALLEL = 3;
/** Vagas por "página" da lista ("Mostrar mais vagas" soma mais esta quantidade). */
export const JOB_BOARD_PAGE_SIZE = 36;
export const JOB_TITLE_MAX = 60;
export const JOB_SUMMARY_MAX = 220;
export const JOB_KEYWORDS_MAX = 12;

const DAY_MS = 86_400_000;

// ── Paga bem ────────────────────────────────────────────────────────────────

/**
 * Piso em dólar por período. Começa em US$20/hora e foi convertido para os
 * outros períodos (semana ≈ 19 h de freela, mês = 4 semanas, ano = 12 meses,
 * vídeo ≈ 5 h de edição, projeto = alguns vídeos).
 */
export const GOOD_PAY_FLOOR_USD: Record<JobPayUnit, number> = {
  hora: 20,
  semana: 375,
  mês: 1500,
  ano: 18000,
  vídeo: 100,
  projeto: 300,
};

/** Só dólar, compara o máximo da faixa; período desconhecido nunca passa. */
export function isGoodPay(pay: JobPay | null | undefined): boolean {
  if (!pay || pay.currency !== "USD" || !pay.unit) return false;
  return pay.maxCents >= GOOD_PAY_FLOOR_USD[pay.unit] * 100;
}

// ── Pagamento como publicado ────────────────────────────────────────────────

/**
 * O pagamento da fonte ganha, como publicado. O lido pela IA só entra quando
 * a fonte não tem valor nenhum, e sempre em dólar. Fonte sem período herda o
 * período que a IA leu no texto.
 */
export function resolvePay(source: JobPay | null | undefined, triage: JobTriage): JobPay | null {
  if (source) {
    return source.unit || !triage.unit ? source : { ...source, unit: triage.unit };
  }
  const min = triage.payMin ?? triage.payMax;
  const max = triage.payMax ?? triage.payMin;
  if (min == null || max == null) return null;
  return {
    minCents: Math.round(Math.min(min, max) * 100),
    maxCents: Math.round(Math.max(min, max) * 100),
    currency: "USD",
    unit: triage.unit,
  };
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "US$",
  BRL: "R$",
  EUR: "€",
  GBP: "£",
  CAD: "CA$",
  AUD: "A$",
};

/** Inteiro com ponto de milhar (sem depender da versão do ICU). */
function groupThousands(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** "US$ 600–1.200 por projeto", "R$ 3.000 por mês", "Valor a combinar". */
export function formatPayLabel(pay: JobPay | null | undefined): string {
  if (!pay) return "Valor a combinar";
  const symbol = CURRENCY_SYMBOLS[pay.currency] ?? pay.currency;
  const min = Math.round(pay.minCents / 100);
  const max = Math.round(pay.maxCents / 100);
  const amount = min === max ? groupThousands(max) : `${groupThousands(min)}–${groupThousands(max)}`;
  return pay.unit ? `${symbol} ${amount} por ${pay.unit}` : `${symbol} ${amount}`;
}

// ── Aberta ao Brasil ────────────────────────────────────────────────────────

/**
 * Sai se a fonte restringe o país ("Só Estados Unidos") ou se a IA leu
 * presencial fora do Brasil ou exigência de residência ou visto em outro país.
 */
export function openToBrazil(location: string | null | undefined, aiOpenToBrazil: boolean): boolean {
  if (location?.trim().startsWith("Só ")) return false;
  return aiOpenToBrazil;
}

// ── Idioma e origem ─────────────────────────────────────────────────────────

// Palavras comuns que não se repetem entre os idiomas (ex.: "de" e "para"
// ficam de fora, porque aparecem em português e em espanhol).
const LANG_WORDS: Record<JobLang, ReadonlySet<string>> = {
  en: new Set([
    "the", "and", "you", "we", "are", "our", "for", "with", "looking", "need", "hiring",
    "is", "a", "an", "to", "of", "your", "will", "must", "who", "per", "editing",
  ]),
  pt: new Set([
    "com", "em", "um", "uma", "você", "vocês", "nós", "nosso", "nossa", "procuro",
    "procuramos", "preciso", "precisamos", "vídeo", "vídeos", "edição", "não", "são",
    "é", "está", "experiência", "também", "vaga", "trabalho", "ao", "pelo", "pela",
  ]),
  es: new Set([
    "el", "los", "las", "con", "una", "nuestro", "nuestra", "buscamos", "busco",
    "necesitamos", "también", "edición", "experiencia", "en", "y", "del", "es", "trabajo",
  ]),
  fr: new Set([
    "nous", "vous", "pour", "avec", "notre", "nos", "une", "est", "les", "des", "le",
    "et", "cherchons", "chaîne", "monteur", "expérience", "vidéo", "vidéos",
  ]),
  de: new Set([
    "wir", "suchen", "einen", "ein", "eine", "für", "unseren", "unser", "und", "die",
    "der", "das", "mit", "ist", "sie", "kanal", "erfahrung",
  ]),
};

/** Idioma pelas palavras comuns do texto; sem pista nenhuma, inglês. */
export function detectLang(text: string): JobLang {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  let best: JobLang = "en";
  let bestScore = 0;
  for (const lang of JOB_LANGS) {
    const set = LANG_WORDS[lang];
    let score = 0;
    for (const word of words) if (set.has(word)) score++;
    if (score > bestScore) {
      best = lang;
      bestScore = score;
    }
  }
  return best;
}

/** Brasileira se o texto é em português (fora "Só Portugal") ou paga em reais. */
export function jobOrigin(job: {
  lang: JobLang;
  location: string | null | undefined;
  currency: string | null | undefined;
}): JobOrigin {
  if (job.currency === "BRL") return "brasileira";
  if (job.lang === "pt" && !job.location?.trim().startsWith("Só Portugal")) return "brasileira";
  return "gringa";
}

// ── Links e fotos ───────────────────────────────────────────────────────────

/** Só https entra na página, como link ou como foto. */
export function safeHttpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Vagas do X ficam sem foto: quem posta costuma ser perfil de vagas. */
export function avatarFor(source: JobSource, avatar: string | null | undefined): string | null {
  return source === "x" ? null : safeHttpsUrl(avatar);
}

// ── Abertura ────────────────────────────────────────────────────────────────

/**
 * Prazo da vaga de fonte por janela (`POST_OPEN_DAYS` depois do post). A de
 * listagem completa não tem prazo: a coleta a fecha quando ela some da fonte.
 */
export function jobClosesAt(source: JobSource, postedAt: string): Date | null {
  if (JOB_SOURCES[source].kind !== "window") return null;
  const posted = Date.parse(postedAt);
  return Number.isNaN(posted) ? null : new Date(posted + POST_OPEN_DAYS * DAY_MS);
}

// ── Campos da página ────────────────────────────────────────────────────────

/** Colunas derivadas de `job_posts`, escritas depois da triagem. */
export interface JobBoardFields {
  /** `keep` e aberta ao Brasil. */
  visible: boolean;
  title: string;
  summary: string;
  payMinCents: number | null;
  payMaxCents: number | null;
  payCurrency: string | null;
  payUnit: JobPayUnit | null;
  format: JobFormat;
  niche: string;
  keywords: string[];
  workMode: JobWorkMode;
  city: string;
  jobType: string;
  location: string;
  beginnerOk: boolean;
  paidTrial: boolean;
  subscribers: number | null;
  avatarUrl: string | null;
  employerName: string;
  lang: JobLang;
  origin: JobOrigin;
  isGoodPay: boolean;
}

function normalizeKeywords(keywords: string[]): string[] {
  const seen = new Set<string>();
  for (const keyword of keywords) {
    const clean = keyword.trim().toLowerCase();
    if (clean) seen.add(clean);
  }
  return [...seen].slice(0, JOB_KEYWORDS_MAX);
}

/** Aplica as regras sobre o que a fonte trouxe e o que a IA leu. */
export function buildBoardFields(raw: RawJob, triage: JobTriage): JobBoardFields {
  const pay = resolvePay(raw.pay, triage);
  const lang = detectLang(`${raw.rawTitle} ${raw.rawText}`);
  const subscribers = raw.employer?.subscribers;
  return {
    visible: triage.keep && openToBrazil(raw.location, triage.openToBrazil),
    title: (triage.titlePt.trim() || raw.rawTitle.trim()).slice(0, JOB_TITLE_MAX),
    summary: triage.summaryPt.trim().slice(0, JOB_SUMMARY_MAX),
    payMinCents: pay?.minCents ?? null,
    payMaxCents: pay?.maxCents ?? null,
    payCurrency: pay?.currency ?? null,
    payUnit: pay?.unit ?? null,
    format: triage.format,
    niche: triage.niche.trim(),
    keywords: normalizeKeywords(triage.keywords),
    workMode: triage.workMode,
    city: triage.city.trim(),
    jobType: raw.jobType?.trim() ?? "",
    location: raw.location?.trim() ?? "",
    beginnerOk: triage.beginnerOk,
    paidTrial: triage.paidTrial,
    subscribers:
      typeof subscribers === "number" && Number.isFinite(subscribers) && subscribers >= 0
        ? Math.round(subscribers)
        : null,
    avatarUrl: avatarFor(raw.source, raw.employer?.avatar),
    employerName: raw.employer?.name?.trim() ?? "",
    lang,
    origin: jobOrigin({ lang, location: raw.location, currency: pay?.currency }),
    isGoodPay: isGoodPay(pay),
  };
}

// ── Filtros da página ───────────────────────────────────────────────────────

export type JobBadge = "new24h" | "goodPay" | "beginner" | "paidTrial";

/** "Presencial ou híbrida" é uma opção só, como no SME. */
export type JobWorkModeFilter = "remote" | "onsite";

export type JobSort = "recent" | "pay";

export interface JobFilters {
  query: string;
  source: JobSource | null;
  format: JobFormat | null;
  workMode: JobWorkModeFilter | null;
  origin: JobOrigin | null;
  lang: JobLang | null;
  /** Selos ligados: a vaga precisa ter todos. */
  badges: readonly JobBadge[];
}

export const EMPTY_JOB_FILTERS: JobFilters = {
  query: "",
  source: null,
  format: null,
  workMode: null,
  origin: null,
  lang: null,
  badges: [],
};

/** Sem acento, minúsculas e espaços simples. */
export function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function isNew24h(job: JobPost, now: Date): boolean {
  const firstSeen = Date.parse(job.firstSeen);
  return !Number.isNaN(firstSeen) && now.getTime() - firstSeen < DAY_MS;
}

function hasBadge(job: JobPost, badge: JobBadge, now: Date): boolean {
  switch (badge) {
    case "new24h":
      return isNew24h(job, now);
    case "goodPay":
      return job.isGoodPay;
    case "beginner":
      return job.beginnerOk;
    case "paidTrial":
      return job.paidTrial;
  }
}

function workModeFilter(mode: JobWorkMode): JobWorkModeFilter {
  return mode === "remota" ? "remote" : "onsite";
}

function searchText(job: JobPost): string {
  return normalizeSearch(
    [job.title, job.summary, job.niche, job.format, job.employerName, job.keywords.join(" ")].join(" "),
  );
}

/** Algum filtro ligado (busca só com espaços não conta). Mostra o "Limpar filtros". */
export function hasActiveJobFilters(filters: JobFilters): boolean {
  return (
    filters.query.trim() !== "" ||
    filters.source !== null ||
    filters.format !== null ||
    filters.workMode !== null ||
    filters.origin !== null ||
    filters.lang !== null ||
    filters.badges.length > 0
  );
}

/** A vaga precisa passar em todos os filtros; cada palavra da busca precisa aparecer. */
export function filterJobs(jobs: readonly JobPost[], filters: JobFilters, now: Date): JobPost[] {
  const terms = normalizeSearch(filters.query).split(" ").filter(Boolean);
  return jobs.filter((job) => {
    if (filters.source && job.source !== filters.source) return false;
    if (filters.format && job.format !== filters.format) return false;
    if (filters.workMode && workModeFilter(job.workMode) !== filters.workMode) return false;
    if (filters.origin && job.origin !== filters.origin) return false;
    if (filters.lang && job.lang !== filters.lang) return false;
    if (!filters.badges.every((badge) => hasBadge(job, badge, now))) return false;
    if (terms.length > 0) {
      const text = searchText(job);
      if (!terms.every((term) => text.includes(term))) return false;
    }
    return true;
  });
}

function postedTime(job: JobPost): number {
  const time = Date.parse(job.postedAt);
  return Number.isNaN(time) ? 0 : time;
}

/**
 * "Mais recentes" pela data do post. "Maior valor" pelo máximo publicado, sem
 * olhar o período (um salário anual vem antes de um valor por vídeo); vaga
 * sem valor vai para o fim. Não muda a lista recebida.
 */
export function sortJobs(jobs: readonly JobPost[], sort: JobSort): JobPost[] {
  const byRecent = (a: JobPost, b: JobPost) => postedTime(b) - postedTime(a);
  if (sort === "recent") return [...jobs].sort(byRecent);
  return [...jobs].sort((a, b) => {
    const diff = (b.pay?.maxCents ?? -1) - (a.pay?.maxCents ?? -1);
    return diff !== 0 ? diff : byRecent(a, b);
  });
}

export interface JobFacetCounts {
  source: Partial<Record<JobSource, number>>;
  format: Partial<Record<JobFormat, number>>;
  origin: Partial<Record<JobOrigin, number>>;
  lang: Partial<Record<JobLang, number>>;
  workMode: Partial<Record<JobWorkModeFilter, number>>;
  badges: Record<JobBadge, number>;
}

function bump<K extends string>(counts: Partial<Record<K, number>>, key: K) {
  counts[key] = (counts[key] ?? 0) + 1;
}

/** Contagens para os seletores e as pílulas (só as opções presentes aparecem). */
export function countByFacet(jobs: readonly JobPost[], now: Date): JobFacetCounts {
  const counts: JobFacetCounts = {
    source: {},
    format: {},
    origin: {},
    lang: {},
    workMode: {},
    badges: { new24h: 0, goodPay: 0, beginner: 0, paidTrial: 0 },
  };
  for (const job of jobs) {
    bump(counts.source, job.source);
    bump(counts.format, job.format);
    bump(counts.origin, job.origin);
    bump(counts.lang, job.lang);
    bump(counts.workMode, workModeFilter(job.workMode));
    for (const badge of Object.keys(counts.badges) as JobBadge[]) {
      if (hasBadge(job, badge, now)) counts.badges[badge]++;
    }
  }
  return counts;
}

// ── Triagem pela IA ─────────────────────────────────────────────────────────

/**
 * Versão do prompt da triagem. Trocar o prompt = subir este número: as vagas
 * abertas triadas com a versão antiga voltam para a fila.
 */
export const TRIAGE_PROMPT_VERSION = 1;
/** Depois de tantas falhas a vaga sai da fila (e aparece no dashboard). */
export const TRIAGE_MAX_ATTEMPTS = 3;
/** Texto de cada vaga que vai para a IA. */
export const TRIAGE_TEXT_MAX = 1500;
const NICHE_MAX = 40;
const CITY_MAX = 120;
const KEYWORD_MAX_LEN = 40;

function str(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function amount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

function oneOf<T extends string>(list: readonly T[], value: unknown): T | null {
  return typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : null;
}

/**
 * Limpa um item da resposta da IA: lista fechada fora da lista vira o padrão,
 * texto é cortado, número vira inteiro não negativo, booleano só com `true`.
 */
export function cleanTriage(raw: unknown): JobTriage | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const keywords = Array.isArray(item.keywords)
    ? normalizeKeywords(item.keywords.filter((k): k is string => typeof k === "string").map((k) => k.slice(0, KEYWORD_MAX_LEN)))
    : [];
  return {
    keep: item.keep === true,
    titlePt: str(item.title_pt, JOB_TITLE_MAX),
    summaryPt: str(item.summary_pt, JOB_SUMMARY_MAX),
    unit: oneOf(JOB_PAY_UNITS, item.unit),
    payMin: amount(item.pay_min),
    payMax: amount(item.pay_max),
    format: oneOf(JOB_FORMATS, item.format) ?? "Outro",
    niche: str(item.niche, NICHE_MAX),
    keywords,
    beginnerOk: item.beginner_ok === true,
    paidTrial: item.paid_trial === true,
    workMode: oneOf(JOB_WORK_MODES, item.work_mode) ?? "remota",
    city: str(item.city, CITY_MAX),
    openToBrazil: item.open_to_brazil !== false,
  };
}

/**
 * Lê a resposta da IA: do primeiro `[` ao último `]`, precisa ser um array.
 * Só entram ids do lote, uma vez cada (a primeira resposta do id fica).
 * Lança erro se não der para ler (o lote tenta de novo).
 */
export function parseTriageResponse(text: string, batchIds: readonly string[]): Map<string, JobTriage> {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) throw new Error("A resposta da triagem não tem um array.");
  const parsed: unknown = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(parsed)) throw new Error("A resposta da triagem não é um array.");
  const allowed = new Set(batchIds);
  const result = new Map<string, JobTriage>();
  for (const item of parsed) {
    const id = (item as { id?: unknown })?.id;
    if (typeof id !== "string" || !allowed.has(id) || result.has(id)) continue;
    const triage = cleanTriage(item);
    if (triage) result.set(id, triage);
  }
  return result;
}

// ── Página ──────────────────────────────────────────────────────────────────

/** Página opcional da área (`member_area_pages.page`). */
export const JOBS_BOARD_PAGE = "jobs";

export function memberJobsPath(creatorSlug: string): string {
  return `/@${creatorSlug}/membros/vagas`;
}

/** "agora há pouco", "há 5 h", "ontem", "há 5 dias". */
export function formatJobAge(postedAt: string, now: Date): string {
  const time = Date.parse(postedAt);
  if (Number.isNaN(time)) return "";
  const hours = Math.floor((now.getTime() - time) / 3_600_000);
  if (hours < 1) return "agora há pouco";
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "ontem" : `há ${days} dias`;
}

function decimalPtBr(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(".", ",");
}

/** Inscritos do canal (YT Jobs): "850 inscritos", "69,9 mil inscritos", "1,3 mi inscritos". */
export function formatSubscribers(count: number | null | undefined): string {
  if (!count || count <= 0) return "";
  if (count < 1000) return `${count} ${count === 1 ? "inscrito" : "inscritos"}`;
  if (count < 1_000_000) return `${decimalPtBr(count / 1000)} mil inscritos`;
  return `${decimalPtBr(count / 1_000_000)} mi inscritos`;
}
