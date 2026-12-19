"use client";

import { createContext, useContext } from "react";

import type { PresenceActivity } from "@vippin/core/domain/community-presence";
import type { CommunityChannel, CommunityPerson } from "@vippin/core/models/community";
import type { MemberEvent } from "@vippin/core/models/member-event";

export interface CommunityContextValue {
  areaId: string;
  areaName: string;
  creatorId: string;
  /** Nome público do criador (ex.: aviso dos canais só de avisos). */
  creatorName: string;
  creatorSlug: string;
  userId: string;
  isOwner: boolean;
  /** Até quando o usuário logado está silenciado (indefinido = não está). */
  mutedUntil?: Date;
  channels: CommunityChannel[];
  /** Perfis já carregados (autores, menções). */
  people: Map<string, CommunityPerson>;
  /** Busca os perfis que ainda não estão em `people` (em lote). */
  ensurePeople: (userIds: string[]) => void;
  /** Guarda perfis vindos do autocomplete. */
  rememberPeople: (people: CommunityPerson[]) => void;
  /** Canal aberto agora: zera o badge e não soma não lidas dele. */
  setActiveChannelId: (channelId: string | null) => void;
  /** Overrides the presence activity while a specific page (e.g. a video) is mounted. */
  setPresenceActivity: (activity: PresenceActivity | undefined) => void;
  /** Events of the area loaded by the shell (null while loading). */
  upcomingEvents: MemberEvent[] | null;
}

export const CommunityContext = createContext<CommunityContextValue | null>(null);

export function useCommunity(): CommunityContextValue {
  const value = useContext(CommunityContext);
  if (!value) throw new Error("useCommunity precisa estar dentro do CommunityShell.");
  return value;
}
