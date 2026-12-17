import type { JobSource } from "@vippin/core/models/job-post";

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
  };
}
