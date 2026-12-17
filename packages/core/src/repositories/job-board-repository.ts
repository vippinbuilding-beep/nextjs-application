import type { JobBoardStatus, JobPost } from "../models/job-post";

/** Leitura da página de vagas. Escrita só no servidor (cron e webhook). */
export interface JobBoardRepository {
  /**
   * Vagas visíveis e abertas, das mais recentes. A RLS só entrega para quem é
   * membro ativo (ou dono) de uma área com a página de vagas ligada; para os
   * outros, a lista vem vazia.
   */
  listOpenJobs(): Promise<JobPost[]>;
  /** Última atualização, quantas vagas a coleta leu e contagem por fonte. */
  getStatus(): Promise<JobBoardStatus>;
  /** A área tem a página de vagas ligada (pelo admin)? */
  isEnabledForArea(areaId: string): Promise<boolean>;
}
