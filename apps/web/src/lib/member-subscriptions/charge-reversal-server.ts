import "server-only";

import { formatBRL } from "@vippin/core/domain/money";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createNotification } from "@/lib/notifications/dispatch";
import { sentParcelsCents } from "@/lib/payments/membership-payouts";

/**
 * Reembolso e disputa de uma cobrança de assinatura (plano 07d). O repasse
 * ao criador só sai em D+30, então quase sempre ainda está pendente: o
 * reembolso o cancela e a disputa o trava. Se já tinha saído, fica o alerta
 * para a equipe cobrar do criador (manual no MVP).
 */

export type ChargeReversal = "refunded" | "disputed" | "dispute_lost";

interface ChargeRow {
  id: string;
  subscription_id: string;
  user_id: string;
  area_id: string;
  amount_cents: number;
  status: string;
  dispute_status: string;
  transfer_status: string;
}

const CHARGE_COLUMNS =
  "id, subscription_id, user_id, area_id, amount_cents, status, dispute_status, transfer_status";

/**
 * A cobrança do evento, pelo id do pagamento. Só sem o id cai na última da
 * assinatura: com um id que ainda não existe (o evento chegou antes da
 * cobrança), outra cobrança seria marcada no lugar.
 */
async function findCharge(subscriptionId: string, paymentId?: string): Promise<ChargeRow | null> {
  const admin = createSupabaseAdminClient();
  if (paymentId) {
    const { data, error } = await admin
      .from("membership_charges")
      .select(CHARGE_COLUMNS)
      .eq("subscription_id", subscriptionId)
      .eq("abacate_payment_id", paymentId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return data as ChargeRow;
    // Falha para o webhook ser reenviado (e o cron reprocessar a caixa):
    // quando a cobrança for registrada, o estorno acha a certa.
    throw new Error(`Cobrança ${paymentId} ainda não registrada; reembolso/disputa fica para depois.`);
  }
  const { data, error } = await admin
    .from("membership_charges")
    .select(CHARGE_COLUMNS)
    .eq("subscription_id", subscriptionId)
    .order("paid_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ChargeRow | null) ?? null;
}

/** Repasse que ainda não saiu: o reembolso cancela, a disputa trava. */
const NOT_SENT = new Set(["pending", "failed", "held"]);
/** Repasse que já não vai sair (nem saiu). */
const ALREADY_STOPPED = new Set(["refunded"]);

/**
 * Marca a cobrança e ajusta o repasse. Idempotente: uma cobrança já marcada
 * não muda de novo nem repete o aviso. Devolve se mudou algo.
 */
export async function reverseSubscriptionCharge(
  subscriptionId: string,
  reversal: ChargeReversal,
  paymentId?: string
): Promise<boolean> {
  const charge = await findCharge(subscriptionId, paymentId);
  if (!charge) {
    console.error("[assinatura] ALERTA: reembolso/disputa sem cobrança registrada:", {
      subscriptionId,
      reversal,
      paymentId,
    });
    return false;
  }

  const notSent = NOT_SENT.has(charge.transfer_status);
  let fields: Record<string, unknown>;
  if (reversal === "refunded") {
    if (charge.status === "refunded") return false;
    fields = {
      status: "refunded",
      refunded_at: new Date().toISOString(),
      ...(notSent ? { transfer_status: "refunded" } : {}),
    };
  } else if (reversal === "disputed") {
    if (charge.status === "refunded" || charge.dispute_status !== "none") return false;
    fields = {
      status: "disputed",
      dispute_status: "open",
      ...(notSent ? { transfer_status: "held" } : {}),
    };
  } else {
    if (charge.dispute_status === "lost") return false;
    fields =
      charge.status === "refunded"
        ? // Já estornada: só registra a disputa perdida (o CHECK exige que
          // estornada tenha `refunded_at`, então o status fica).
          { dispute_status: "lost" }
        : {
            status: "disputed",
            dispute_status: "lost",
            ...(notSent ? { transfer_status: "refunded" } : {}),
          };
  }

  const admin = createSupabaseAdminClient();
  const { data: updated, error } = await admin
    .from("membership_charges")
    .update(fields)
    .eq("id", charge.id)
    // Mesmo estado que foi lido: um saque no meio do caminho não é apagado.
    .eq("transfer_status", charge.transfer_status)
    .eq("status", charge.status)
    .select("id");
  if (error) throw new Error(error.message);
  if ((updated ?? []).length === 0) {
    throw new Error("A cobrança mudou durante o reembolso/disputa; tente de novo.");
  }

  if (!notSent && !ALREADY_STOPPED.has(charge.transfer_status)) {
    console.error("[assinatura] ALERTA: repasse já enviado ao criador; cobrar manualmente:", {
      chargeId: charge.id,
      reversal,
      transferStatus: charge.transfer_status,
    });
  } else if (notSent) {
    // Anual: as parcelas que restam param aqui, mas as dos meses que já
    // passaram podem ter saído.
    const alreadySent = await sentParcelsCents(admin, charge.id);
    if (alreadySent > 0) {
      console.error("[assinatura] ALERTA: parte do repasse já enviada ao criador (parcelas); cobrar manualmente:", {
        chargeId: charge.id,
        reversal,
        sentCents: alreadySent,
      });
    }
  }
  if (reversal !== "refunded") {
    console.error("[assinatura] ALERTA: disputa no cartão; acompanhar na AbacatePay:", {
      chargeId: charge.id,
      reversal,
    });
  }

  if (reversal === "refunded") {
    const { data: area } = await admin
      .from("member_areas")
      .select("name")
      .eq("id", charge.area_id)
      .maybeSingle();
    await createNotification({
      userId: charge.user_id,
      type: "membership_refunded",
      title: `Reembolso de ${(area?.name as string | undefined) ?? "área de membros"}`,
      body: `O valor de ${formatBRL(charge.amount_cents)} foi estornado. O prazo para aparecer depende do seu banco.`,
      href: "/my-memberships",
      metadata: { areaId: charge.area_id, subscriptionId, chargeId: charge.id },
    });
  }
  return true;
}
