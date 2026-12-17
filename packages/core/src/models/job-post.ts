/**
 * Vagas de edição de vídeo da página "Vagas" da área de membros.
 *
 * Uma coleta só, para a plataforma toda: as vagas não pertencem a um criador.
 * Os valores de `JobFormat`, `JobPayUnit` e `JobWorkMode` são em pt-BR porque
 * são os mesmos que a IA devolve e que a página mostra (e os CHECKs do banco
 * usam os mesmos textos).
 */

export type JobSource = "ytjobs" | "himalayas" | "linkedin" | "indeed" | "x" | "reddit";

export type JobFormat =
  | "Vídeo longo"
  | "Shorts"
  | "Podcast"
  | "Anúncios e UGC"
  | "Documentário"
  | "Animação"
  | "Cortes e compilações"
  | "Outro";

export type JobPayUnit = "vídeo" | "hora" | "semana" | "mês" | "ano" | "projeto";

export type JobWorkMode = "remota" | "presencial" | "híbrida";

export type JobOrigin = "gringa" | "brasileira";

export type JobLang = "en" | "pt" | "es" | "fr" | "de";

/** Pagamento exatamente como publicado: sem conversão de moeda. */
export interface JobPay {
  minCents: number;
  maxCents: number;
  /** Código ISO 4217 (`USD`, `BRL`, `EUR`...). */
  currency: string;
  /** `null` quando a fonte e a IA não dizem o período. */
  unit: JobPayUnit | null;
}

/** O que cada fonte devolve: o contrato entre a coleta e o resto. */
export interface RawJob {
  /** `<fonte>-<id na fonte>`, ex.: `ytjobs-46947`. */
  id: string;
  source: JobSource;
  url: string;
  /** ISO 8601. */
  postedAt: string;
  rawTitle: string;
  rawText: string;
  pay?: JobPay | null;
  /** "Aceita Brasil", "Só Estados Unidos", "Qualquer país"... */
  location?: string;
  employer?: { name?: string; avatar?: string; subscribers?: number };
  /** Cidade, modalidade, habilidades e avisos da fonte, para a IA. */
  hints?: string[];
  jobType?: string;
  /** O Indeed marca vagas expiradas. */
  expired?: boolean;
}

/** O que a IA devolve por vaga (já validado). */
export interface JobTriage {
  /** Alguém contratando edição de vídeo e pagando em dinheiro. */
  keep: boolean;
  titlePt: string;
  summaryPt: string;
  unit: JobPayUnit | null;
  /** Em dólar, só quando a fonte não tem valor e o texto diz um. */
  payMin: number | null;
  payMax: number | null;
  format: JobFormat;
  niche: string;
  keywords: string[];
  beginnerOk: boolean;
  paidTrial: boolean;
  workMode: JobWorkMode;
  city: string;
  openToBrazil: boolean;
}

/** Vaga como a página mostra. */
export interface JobPost {
  id: string;
  source: JobSource;
  url: string;
  postedAt: string;
  firstSeen: string;
  lang: JobLang;
  origin: JobOrigin;
  title: string;
  summary: string;
  pay: JobPay | null;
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
  isGoodPay: boolean;
}

/** Linha de status da página. */
export interface JobBoardStatus {
  updatedAt: string | null;
  /** Quantas vagas a última coleta leu. */
  checked: number;
  counts: Partial<Record<JobSource, number>>;
}
