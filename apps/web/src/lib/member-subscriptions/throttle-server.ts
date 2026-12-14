import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

/**
 * Limites de chamadas à AbacatePay disparadas por usuários (status, portal,
 * novo checkout). A chave da AbacatePay é uma só para a plataforma inteira:
 * um usuário em loop não pode esgotá-la para os outros pagamentos.
 */

/** Intervalo mínimo entre consultas à AbacatePay pela mesma assinatura. */
export const PROVIDER_CHECK_COOLDOWN_MS = 10_000;

/** Tentativas de assinar a mesma área por pessoa, por hora. */
export const MAX_SUBSCRIBE_ATTEMPTS_PER_HOUR = 10;

/**
 * Reserva a vez de chamar a AbacatePay por esta assinatura (atômico: só uma
 * chamada a cada `cooldownMs`). Devolve false se outra chamada foi recente.
 * Nunca lança: se o banco falhar aqui, só pula a chamada (a página de volta
 * continua consultando o status gravado em vez de cair num erro).
 */
export async function claimProviderCall(
  subscriptionId: string,
  column: "last_reconciled_at" | "portal_requested_at",
  cooldownMs: number = PROVIDER_CHECK_COOLDOWN_MS
): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const now = new Date();
  const { data, error } = await admin
    .from("member_subscriptions")
    .update({ [column]: now.toISOString() })
    .eq("id", subscriptionId)
    .or(`${column}.is.null,${column}.lt.${new Date(now.getTime() - cooldownMs).toISOString()}`)
    .select("id");
  if (error) {
    console.error("[assinatura] não reservou a consulta à AbacatePay:", error.message);
    return false;
  }
  return (data ?? []).length > 0;
}

/** A pessoa já tentou assinar esta área vezes demais na última hora? */
export async function tooManySubscribeAttempts(areaId: string, userId: string): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { count, error } = await admin
    .from("member_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("area_id", areaId)
    .eq("user_id", userId)
    .gt("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
  if (error) throw new Error(error.message);
  return (count ?? 0) >= MAX_SUBSCRIBE_ATTEMPTS_PER_HOUR;
}
