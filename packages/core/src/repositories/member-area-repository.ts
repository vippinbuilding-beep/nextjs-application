import type {
  MemberArea,
  MemberAreaMember,
  MemberAreaStatus,
  MemberAreaSummary,
  MemberPlan,
  MyMembership,
} from "../models/member-area";

export interface MemberAreaInput {
  name: string;
  description?: string | null;
  rules?: string | null;
  /** `#rrggbb`; null or empty = default yellow. */
  buttonColor?: string | null;
}

export interface MemberPlanInput {
  name: string;
  priceCents: number;
  /** `null` desliga o plano anual. */
  annualPriceCents?: number | null;
  benefits?: string | null;
}

export interface AddMemberInput {
  /** E-mail ou @ do usuário. */
  identifier: string;
  planId: string;
}

export interface MemberAreaRepository {
  /** Área do criador (ou null se ele ainda não criou). */
  getByCreator(creatorId: string): Promise<MemberArea | null>;
  /** Cria a área do criador ou atualiza a existente. */
  save(creatorId: string, data: MemberAreaInput): Promise<MemberArea>;
  /**
   * Publica ou tira do ar. `cancelPending`: a área saiu do ar, mas nem todas
   * as assinaturas foram canceladas agora (o cron diário completa).
   * `inBackground`: área grande, as assinaturas estão sendo canceladas depois
   * da resposta.
   */
  setStatus(
    areaId: string,
    status: MemberAreaStatus
  ): Promise<{ cancelPending: boolean; inBackground: boolean }>;
  /** Sobe a capa (upload presigned) e grava o caminho na área. */
  uploadCover(areaId: string, file: File): Promise<MemberArea>;
  removeCover(areaId: string): Promise<void>;
  /** Banner of the area sidebar (Discord style), separate from the cover. */
  uploadBanner(areaId: string, file: File): Promise<MemberArea>;
  removeBanner(areaId: string): Promise<void>;
  /** Community logo for the areas bar. */
  uploadLogo(areaId: string, file: File): Promise<MemberArea>;
  removeLogo(areaId: string): Promise<void>;

  /** Planos da área. O dono recebe também os arquivados. */
  listPlans(areaId: string): Promise<MemberPlan[]>;
  createPlan(areaId: string, data: MemberPlanInput): Promise<MemberPlan>;
  updatePlan(planId: string, data: Partial<MemberPlanInput>): Promise<void>;
  setPlanActive(planId: string, isActive: boolean): Promise<void>;

  /** Membros da área do criador logado (todos os status). */
  listMembers(): Promise<MemberAreaMember[]>;
  /** Adiciona (ou reativa) um membro por e-mail ou @. */
  addMember(data: AddMemberInput): Promise<MemberAreaMember>;
  /** Remove o acesso (status `cancelada`, mantém o histórico). */
  removeMember(membershipId: string): Promise<void>;
  /** Devolve o acesso a quem foi removido. */
  reactivateMember(membershipId: string): Promise<void>;
  /** Silencia na comunidade até a data (null tira o silêncio). */
  setMemberMute(membershipId: string, until: Date | null): Promise<void>;
  changeMemberPlan(membershipId: string, planId: string): Promise<void>;

  /** Áreas de que o usuário participa (só memberships com acesso valendo). */
  listMyMemberships(userId: string): Promise<MyMembership[]>;
  /** Não lidas e próximo evento de cada área do usuário logado. */
  listMySummaries(): Promise<MemberAreaSummary[]>;
}
