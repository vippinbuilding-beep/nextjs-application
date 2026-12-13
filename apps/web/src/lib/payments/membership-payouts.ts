import "server-only";

import type { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

/**
 * Repasse das cobranças de assinatura da área de membros (plano 07d). Uma
 * cobrança entra no saque do criador quando está paga, liberada
 * (`funds_available_at`: D+30 no cartão, que já cobre o arrependimento de 7
 * dias) e sem disputa em aberto ou perdida.
 */

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

export interface MembershipChargePayout {
  id: string;
  creatorId: string;
  creatorNetCents: number;
}

/** Disputa que não trava o repasse. */
const PAYABLE_DISPUTE_STATUSES = ["none", "won"];

function toPayout(row: { id: string; creator_id: string; creator_net_cents: number }): MembershipChargePayout {
  return { id: row.id, creatorId: row.creator_id, creatorNetCents: row.creator_net_cents };
}

/** Cobranças do criador prontas para o saque (pendentes ou que falharam antes). */
export async function listPayableMembershipCharges(
  admin: AdminClient,
  creatorId: string,
  now: Date = new Date()
): Promise<MembershipChargePayout[]> {
  const { data, error } = await admin
    .from("membership_charges")
    .select("id, creator_id, creator_net_cents")
    .eq("creator_id", creatorId)
    .eq("status", "paid")
    .in("transfer_status", ["pending", "failed"])
    .in("dispute_status", PAYABLE_DISPUTE_STATUSES)
    .lte("funds_available_at", now.toISOString())
    // Já tem Pix registrado (pago num saque enquanto estava retida): nunca de novo.
    .is("abacate_transfer_id", null)
    .order("paid_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map(toPayout);
}

/** Cobranças pagas que ainda esperam a liberação do cartão. */
export async function summarizeAwaitingRelease(
  admin: AdminClient,
  creatorId: string,
  now: Date = new Date()
): Promise<{ cents: number; count: number; nextReleaseAt: Date | null }> {
  const { data, error } = await admin
    .from("membership_charges")
    .select("creator_net_cents, funds_available_at")
    .eq("creator_id", creatorId)
    .eq("status", "paid")
    .eq("transfer_status", "pending")
    .in("dispute_status", PAYABLE_DISPUTE_STATUSES)
    .gt("funds_available_at", now.toISOString())
    .order("funds_available_at", { ascending: true });
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  return {
    cents: rows.reduce((sum, row) => sum + (row.creator_net_cents as number), 0),
    count: rows.length,
    nextReleaseAt: rows[0] ? new Date(rows[0].funds_available_at as string) : null,
  };
}

/** Repasses que falharam há pelo menos `minAgeMs` (novas tentativas do cron). */
export async function listFailedMembershipChargePayouts(
  admin: AdminClient,
  limit: number,
  minAgeMs: number,
  creatorId?: string
): Promise<MembershipChargePayout[]> {
  const cutoff = new Date(Date.now() - minAgeMs).toISOString();
  let query = admin
    .from("membership_charges")
    .select("id, creator_id, creator_net_cents");
  if (creatorId) query = query.eq("creator_id", creatorId);
  const { data, error } = await query
    .eq("status", "paid")
    .eq("transfer_status", "failed")
    .in("dispute_status", PAYABLE_DISPUTE_STATUSES)
    .is("abacate_transfer_id", null)
    .lte("funds_available_at", new Date().toISOString())
    .lt("updated_at", cutoff)
    .order("updated_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map(toPayout);
}

/**
 * Marca como repassadas as cobranças que seguem pagáveis. Uma que foi
 * estornada ou contestada enquanto o Pix saía não é sobrescrita: o dinheiro
 * foi junto e a equipe precisa cobrar do criador (ALERTA).
 */
export async function markMembershipChargesSent(
  admin: AdminClient,
  ids: string[],
  transferId: string
): Promise<void> {
  if (ids.length === 0) return;
  const { data, error } = await admin
    .from("membership_charges")
    .update({ transfer_status: "sent", abacate_transfer_id: transferId, transfer_error: null })
    .in("id", ids)
    .eq("status", "paid")
    .in("transfer_status", ["pending", "failed"])
    .select("id");
  if (error) throw new Error(error.message);
  const updated = new Set((data ?? []).map((row) => row.id as string));
  const missed = ids.filter((id) => !updated.has(id));
  if (missed.length > 0) {
    // Retida, estornada ou contestada no meio do saque: o dinheiro saiu
    // mesmo assim. Grava a transferência nela, para nenhuma liberação
    // (republicar a área, liberação à mão) pagar de novo.
    const { error: stampError } = await admin
      .from("membership_charges")
      .update({ abacate_transfer_id: transferId })
      .in("id", missed)
      .is("abacate_transfer_id", null);
    if (stampError) console.error("[repasse] não gravou a transferência nas cobranças retidas:", stampError.message);
    // Voltou a pendente entre as duas escritas (a retenção foi desfeita ou
    // liberada no meio): agora fica como repassada.
    const { error: resendError } = await admin
      .from("membership_charges")
      .update({ transfer_status: "sent", transfer_error: null })
      .in("id", missed)
      .eq("abacate_transfer_id", transferId)
      .in("transfer_status", ["pending", "failed"]);
    if (resendError) console.error("[repasse] não marcou como repassada a cobrança que voltou a pendente:", resendError.message);
    console.error(
      "[repasse] ALERTA: cobrança retida/estornada/contestada durante o saque, repassada mesmo assim; não liberar de novo, cobrar do criador se for o caso:",
      { chargeIds: missed, transferId }
    );
  }
}

export async function markMembershipChargesFailed(
  admin: AdminClient,
  ids: string[],
  message: string
): Promise<void> {
  if (ids.length === 0) return;
  await admin
    .from("membership_charges")
    .update({ transfer_status: "failed", transfer_error: message.slice(0, 2000) })
    .in("id", ids)
    .in("transfer_status", ["pending", "failed"]);
}
