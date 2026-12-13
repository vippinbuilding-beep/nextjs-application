import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

/**
 * Um saque por criador por vez (`creator_payout_locks`). Sem isso, dois
 * saques simultâneos leem o mesmo saldo e mandam dois Pix. A reserva vale
 * até a função terminar; uma reserva mais velha que `STALE_MS` (a função
 * caiu) pode ser retomada.
 */
const STALE_MS = 10 * 60 * 1000;

/** Roda `fn` com a reserva do criador, ou devolve null se outro saque estiver em curso. */
export async function withCreatorPayoutLock<T>(
  creatorId: string,
  fn: () => Promise<T>
): Promise<T | null> {
  const admin = createSupabaseAdminClient();
  const acquired = await tryAcquire(admin, creatorId);
  if (!acquired) return null;
  try {
    return await fn();
  } finally {
    const { error } = await admin
      .from("creator_payout_locks")
      .delete()
      .eq("creator_id", creatorId)
      .eq("locked_at", acquired);
    if (error) console.error("[repasse] não liberou a reserva do saque:", error.message);
  }
}

/** Devolve o `locked_at` da reserva obtida, ou null. */
async function tryAcquire(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  creatorId: string
): Promise<string | null> {
  const { data, error } = await admin
    .from("creator_payout_locks")
    .insert({ creator_id: creatorId })
    .select("locked_at")
    .single();
  if (!error) return data.locked_at as string;
  if (error.code !== "23505") throw new Error(error.message);

  // Já reservado: só retoma uma reserva vencida, de forma atômica (o update
  // condicionado ao `locked_at` velho só passa para um).
  const staleBefore = new Date(Date.now() - STALE_MS).toISOString();
  const { data: taken, error: takeError } = await admin
    .from("creator_payout_locks")
    .update({ locked_at: new Date().toISOString() })
    .eq("creator_id", creatorId)
    .lt("locked_at", staleBefore)
    .select("locked_at");
  if (takeError) throw new Error(takeError.message);
  return (taken?.[0]?.locked_at as string | undefined) ?? null;
}
