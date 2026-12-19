import type { CommunityPost } from "@vippin/core/models/community";
import { supabase } from "@vippin/supabase/client/client";
import {
  toCommunityPost,
  type CommunityPostRow,
} from "@vippin/supabase/infrastructure/supabase/supabase-community-repository";

export type CommunityPostEvent = { kind: "insert" | "update"; post: CommunityPost };

type Listener = (event: CommunityPostEvent) => void;

const communityRealtimeState = new Map<
  string,
  { channel: ReturnType<typeof supabase.channel>; listeners: Set<Listener> }
>();

/**
 * Posts novos e alterados (edição, lápide, fixar, contador de respostas) de
 * uma área, num canal Realtime compartilhado. A RLS de `community_posts` faz
 * o Realtime entregar só os canais que o usuário enxerga.
 */
export function subscribeToCommunityPosts(areaId: string, listener: Listener): () => void {
  let state = communityRealtimeState.get(areaId);

  if (!state) {
    const listeners = new Set<Listener>();
    const emit = (kind: CommunityPostEvent["kind"], row: CommunityPostRow | null) => {
      if (!row?.id) return;
      const post = toCommunityPost(row);
      listeners.forEach((fn) => fn({ kind, post }));
    };

    const channel = supabase
      .channel(`community:${areaId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "community_posts",
          filter: `area_id=eq.${areaId}`,
        },
        (payload) => emit("insert", payload.new as CommunityPostRow | null)
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "community_posts",
          filter: `area_id=eq.${areaId}`,
        },
        (payload) => emit("update", payload.new as CommunityPostRow | null)
      )
      .subscribe();

    state = { channel, listeners };
    communityRealtimeState.set(areaId, state);
  }

  state.listeners.add(listener);

  return () => {
    state!.listeners.delete(listener);
    if (state!.listeners.size === 0) {
      void supabase.removeChannel(state!.channel);
      communityRealtimeState.delete(areaId);
    }
  };
}
