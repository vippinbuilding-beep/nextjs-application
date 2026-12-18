import type { JobSource } from "@vippin/core/models/job-post";

/** Folga da janela: a coleta anterior pode ter começado um pouco antes. */
const WINDOW_SLACK_MS = 2 * 3600 * 1000;

/** Horas desde a última coleta `ok` da fonte, com folga (para escolher a janela da busca). */
export function hoursSince(since: Date, now: Date): number {
  return (now.getTime() - since.getTime() + WINDOW_SLACK_MS) / 3_600_000;
}

/** Uma execução de ator do Apify: o que mandar e os tetos da execução. */
export interface ApifySourceRun<Input = Record<string, unknown>> {
  source: JobSource;
  /** `usuario~ator`, como a API REST espera. */
  actorId: string;
  /** Rótulo curto para o log (`job_source_runs`). */
  label: string;
  input: Input;
  options: {
    timeoutSecs: number;
    memoryMbytes: number;
    /** Teto de itens cobrados (atores pagos por resultado). */
    maxItems: number;
    /** Teto de gasto da execução, em dólar. */
    maxTotalChargeUsd: number;
    /**
     * Página da busca (fontes paginadas, como o X). Não vai para o Apify: só
     * viaja com a execução na fila, em `run_options`.
     */
    page?: number;
  };
}
