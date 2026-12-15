import "server-only";

import type { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

/**
 * Repasse das cobranças de assinatura da área de membros (plano 07d), em
 * parcelas (`membership_charge_parcels`, migration 20270104): o mensal tem
 * uma, liberada no D+30; o anual tem 12, uma por mês, para o criador receber
 * pró-rata e um corte de acesso no meio do ano ainda ter o que reter.
 *
 * A cobrança é a trava: paga, sem disputa em aberto ou perdida, não retida
 * e sem Pix registrado nela. A parcela entra no saque quando a data dela
 * chega e ela ainda não tem transferência. Os ids que circulam no saque e no
 * cron são das parcelas.
 */

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

export interface MembershipChargePayout {
  /** Id da parcela. */
  id: string;
  creatorId: string;
  creatorNetCents: number;
}

/** Disputa que não trava o repasse. */
const PAYABLE_DISPUTE_STATUSES = ["none", "won"];
/** Estado da cobrança que deixa as parcelas saírem. */
const OPEN_CHARGE_TRANSFER_STATUSES = ["pending", "failed"];

const PARCEL_COLUMNS =
  "id, creator_id, amount_cents, available_at, charge:membership_charges!inner(id, status, dispute_status, transfer_status, abacate_transfer_id)";

interface ParcelRow {
  id: string;
  creator_id: string;
  amount_cents: number;
  available_at: string;
}

function toPayout(row: ParcelRow): MembershipChargePayout {
  return { id: row.id, creatorId: row.creator_id, creatorNetCents: row.amount_cents };
}

/** Parcelas cuja cobrança ainda pode repassar. */
function parcelsOfOpenCharges(admin: AdminClient) {
  return admin
    .from("membership_charge_parcels")
    .select(PARCEL_COLUMNS)
    .eq("charge.status", "paid")
    .in("charge.transfer_status", OPEN_CHARGE_TRANSFER_STATUSES)
    .in("charge.dispute_status", PAYABLE_DISPUTE_STATUSES)
    // Pix registrado na cobrança (paga num saque enquanto estava retida): nunca de novo.
    .is("charge.abacate_transfer_id", null)
    // Parcela com Pix registrado: nunca de novo.
    .is("abacate_transfer_id", null);
}

/** Parcelas do criador prontas para o saque (pendentes ou que falharam antes). */
export async function listPayableMembershipCharges(
  admin: AdminClient,
  creatorId: string,
  now: Date = new Date()
): Promise<MembershipChargePayout[]> {
  const { data, error } = await parcelsOfOpenCharges(admin)
    .eq("creator_id", creatorId)
    .in("transfer_status", ["pending", "failed"])
    .lte("available_at", now.toISOString())
    .order("available_at", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as ParcelRow[]).map(toPayout);
}

/** Parcelas que ainda esperam a data (D+30 do cartão; no anual, mês a mês). */
export async function summarizeAwaitingRelease(
  admin: AdminClient,
  creatorId: string,
  now: Date = new Date()
): Promise<{ cents: number; count: number; nextReleaseAt: Date | null }> {
  const { data, error } = await parcelsOfOpenCharges(admin)
    .eq("creator_id", creatorId)
    .eq("transfer_status", "pending")
    .gt("available_at", now.toISOString())
    .order("available_at", { ascending: true });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as ParcelRow[];
  return {
    cents: rows.reduce((sum, row) => sum + row.amount_cents, 0),
    count: rows.length,
    nextReleaseAt: rows[0] ? new Date(rows[0].available_at) : null,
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
  let query = parcelsOfOpenCharges(admin);
  if (creatorId) query = query.eq("creator_id", creatorId);
  const { data, error } = await query
    .eq("transfer_status", "failed")
    .lte("available_at", new Date().toISOString())
    .lt("updated_at", cutoff)
    .order("updated_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as ParcelRow[]).map(toPayout);
}

/** Parcelas do lote que seguem falhas (o cron confere antes de reenviar). */
export async function countFailedMembershipParcels(admin: AdminClient, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { count, error } = await admin
    .from("membership_charge_parcels")
    .select("id, charge:membership_charges!inner(status)", { count: "exact", head: true })
    .in("id", ids)
    .eq("transfer_status", "failed")
    .eq("charge.status", "paid");
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * Marca como repassadas as parcelas do saque. O dinheiro saiu: toda parcela
 * do lote fica com a transferência, mesmo que a cobrança tenha sido retida,
 * estornada ou contestada no meio (essa vira ALERTA para a equipe cobrar do
 * criador). A cobrança cujas parcelas saíram todas vira `sent`.
 */
export async function markMembershipChargesSent(
  admin: AdminClient,
  ids: string[],
  transferId: string
): Promise<void> {
  if (ids.length === 0) return;
  const { data: stamped, error } = await admin
    .from("membership_charge_parcels")
    .update({ transfer_status: "sent", abacate_transfer_id: transferId, transfer_error: null })
    .in("id", ids)
    .is("abacate_transfer_id", null)
    .select("charge_id");
  if (error) throw new Error(error.message);
  const chargeIds = [...new Set((stamped ?? []).map((row) => row.charge_id as string))];
  if (chargeIds.length === 0) return;

  const { data: charges, error: chargesError } = await admin
    .from("membership_charges")
    .select("id, status, dispute_status, transfer_status")
    .in("id", chargeIds);
  if (chargesError) throw new Error(chargesError.message);
  const { data: open, error: openError } = await admin
    .from("membership_charge_parcels")
    .select("charge_id")
    .in("charge_id", chargeIds)
    .is("abacate_transfer_id", null);
  if (openError) throw new Error(openError.message);
  const stillOpen = new Set((open ?? []).map((row) => row.charge_id as string));

  const interrupted: string[] = [];
  for (const charge of charges ?? []) {
    const payable =
      charge.status === "paid" &&
      OPEN_CHARGE_TRANSFER_STATUSES.includes(charge.transfer_status as string) &&
      PAYABLE_DISPUTE_STATUSES.includes(charge.dispute_status as string);
    if (!payable) interrupted.push(charge.id as string);
    if (stillOpen.has(charge.id as string)) continue;
    // Todas as parcelas saíram: a cobrança fica com a transferência (nenhuma
    // liberação a paga de novo) e, se seguia aberta, vira repassada.
    const { error: stampError } = await admin
      .from("membership_charges")
      .update({ abacate_transfer_id: transferId })
      .eq("id", charge.id as string)
      .is("abacate_transfer_id", null);
    if (stampError) console.error("[repasse] não gravou a transferência na cobrança:", stampError.message);
    const { error: sentError } = await admin
      .from("membership_charges")
      .update({ transfer_status: "sent", transfer_error: null })
      .eq("id", charge.id as string)
      .eq("abacate_transfer_id", transferId)
      .in("transfer_status", OPEN_CHARGE_TRANSFER_STATUSES);
    if (sentError) console.error("[repasse] não marcou a cobrança como repassada:", sentError.message);
  }
  if (interrupted.length > 0) {
    console.error(
      "[repasse] ALERTA: cobrança retida/estornada/contestada durante o saque, repassada mesmo assim; não liberar de novo, cobrar do criador se for o caso:",
      { chargeIds: interrupted, transferId }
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
    .from("membership_charge_parcels")
    .update({ transfer_status: "failed", transfer_error: message.slice(0, 2000) })
    .in("id", ids)
    .is("abacate_transfer_id", null)
    .in("transfer_status", ["pending", "failed"]);
}

/** Quanto de uma cobrança já foi repassado ao criador (parcelas com Pix). */
export async function sentParcelsCents(admin: AdminClient, chargeId: string): Promise<number> {
  const { data, error } = await admin
    .from("membership_charge_parcels")
    .select("amount_cents")
    .eq("charge_id", chargeId)
    .not("abacate_transfer_id", "is", null);
  if (error) throw new Error(error.message);
  return (data ?? []).reduce((sum, row) => sum + (row.amount_cents as number), 0);
}
