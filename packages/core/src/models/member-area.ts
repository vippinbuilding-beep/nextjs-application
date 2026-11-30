export type MemberAreaStatus = "draft" | "active";

export interface MemberArea {
  id: string;
  creatorId: string;
  name: string;
  description?: string;
  rules?: string;
  coverPath?: string;
  coverMime?: string;
  status: MemberAreaStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemberPlan {
  id: string;
  areaId: string;
  name: string;
  /** Preço mensal guardado para quando a cobrança recorrente existir. */
  priceCents: number;
  benefits?: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type MembershipStatus = "ativa" | "cancelada" | "expirada";

export type MembershipSource = "manual";

export interface Membership {
  id: string;
  areaId: string;
  planId: string;
  userId: string;
  status: MembershipStatus;
  /** Nulo = sem prazo (membro adicionado à mão). */
  activeUntil?: Date;
  source: MembershipSource;
  addedBy?: string;
  canceledAt?: Date;
  /** Silenciado na comunidade até esta data (não publica). */
  mutedUntil?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/** Membro na lista do painel do criador (com dados públicos do perfil). */
export interface MemberAreaMember extends Membership {
  planName: string;
  user: {
    id: string;
    name: string;
    slug?: string;
    /** E-mail mascarado (ex.: "jo***@gmail.com"), para o criador reconhecer quem é. */
    maskedEmail?: string;
    avatarPath?: string;
    avatarUrl?: string;
  };
}

/** Área de que o usuário participa ("Minhas áreas de membros"). */
export interface MyMembership extends Membership {
  planName: string;
  area: {
    id: string;
    name: string;
    description?: string;
    coverPath?: string;
    creatorId: string;
    creatorName: string;
    creatorSlug?: string;
  };
}
