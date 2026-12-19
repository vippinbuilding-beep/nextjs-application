export type MemberAreaStatus = "draft" | "active";

export interface MemberArea {
  id: string;
  creatorId: string;
  name: string;
  description?: string;
  rules?: string;
  coverPath?: string;
  coverMime?: string;
  /** Banner at the top of the area's sidebar; falls back to the cover. */
  bannerPath?: string;
  bannerMime?: string;
  /** Community logo (square), shown in the areas bar instead of the initials. */
  logoPath?: string;
  logoMime?: string;
  /** Color of the area's buttons (`#rrggbb`); empty = default yellow. */
  buttonColor?: string;
  status: MemberAreaStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemberPlan {
  id: string;
  areaId: string;
  name: string;
  /** Preço mensal (assinatura mensal). */
  priceCents: number;
  /** Preço do plano anual; vazio = o criador não oferece o anual. */
  annualPriceCents?: number;
  benefits?: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * `inadimplente`: a cobrança da assinatura falhou e a AbacatePay ainda está
 * tentando; o acesso continua até `activeUntil`.
 */
export type MembershipStatus = "ativa" | "inadimplente" | "cancelada" | "expirada";

/** `manual`: adicionado pelo criador; `subscription`: assinatura paga. */
export type MembershipSource = "manual" | "subscription";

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

/** Resumo da assinatura que mantém uma membership (`source = 'subscription'`). */
export interface MyMembershipSubscription {
  paymentMethod: "card" | "pix";
  id: string;
  interval: "month" | "year";
  amountCents: number;
  status: "pendente" | "ativa" | "inadimplente" | "cancelada" | "expirada";
  currentPeriodEnd?: Date;
  canceledAt?: Date;
  cardBrand?: string;
  cardLastFour?: string;
}

/** Área de que o usuário participa ("Minhas áreas de membros"). */
export interface MyMembership extends Membership {
  planName: string;
  /** Presente quando o acesso vem de uma assinatura. */
  subscription?: MyMembershipSubscription;
  area: {
    id: string;
    name: string;
    description?: string;
    coverPath?: string;
    logoPath?: string;
    creatorId: string;
    creatorName: string;
    creatorSlug?: string;
  };
}

/** Resumo de uma área para "Minhas áreas": não lidas e próximo evento. */
export interface MemberAreaSummary {
  areaId: string;
  /** Soma das não lidas dos canais (cada canal conta até 100). */
  unreadCount: number;
  nextEventStartsAt?: Date;
}

/** Imagem ou vídeo da galeria da página pública da área (ordem = `sortOrder`). */
export interface MemberAreaMedia {
  id: string;
  kind: "image" | "video";
  /** URL já pronta para o navegador (signed URL ou arquivo público). */
  src: string;
  /** Quadro mostrado antes de o vídeo tocar e na miniatura. */
  posterSrc?: string;
  alt: string;
}

/** Avaliação pública da área, deixada por quem é (ou foi) membro. */
export interface MemberAreaReview {
  id: string;
  /** 1 a 5. */
  rating: number;
  text: string;
  createdAt: Date;
  /** Quanto tempo a pessoa era membro quando avaliou. */
  memberForDays: number;
  stillMember: boolean;
  author: {
    id: string;
    name: string;
    avatarPath?: string;
    avatarUrl?: string;
  };
}
