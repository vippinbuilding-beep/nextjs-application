import "server-only";

import { gracePeriodEnd } from "@vippin/core/domain/member-subscription";
import type { MemberSubscriptionCanceledBy } from "@vippin/core/models/member-subscription";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { getSubscriptionGateway } from "@vippin/supabase/factories/payment-factory";
import { createNotification } from "@/lib/notifications/dispatch";
import {
  CREATOR_CLOSED_CHECKOUT_PREFIX,
  SUBSCRIPTION_ROW_COLUMNS,
  type SubscriptionRow,
  areaInfo,
  endSubscriptionMembershipAccess,
  withCarryOver,
} from "./sync-server";

/**
 * Cancelamentos pedidos na Vippin: pelo membro (botão em Minhas áreas) e pelo
 * criador (remover membro, devolver acesso manual, tirar a área do ar). A
 * AbacatePay cancela na hora (D13); o acesso de quem pagou é tratado por quem
 * chama. A linha é gravada antes de chamar a API (o webhook de cancelamento
 * chega na hora); se a API falhar, ela volta a ser viva e o erro sobe.
 */

export class SubscriptionCancelError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

const DATE_PT: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
};

/**
 * Marca a linha `cancelada` (com quem e por quê) e só então cancela no
 * provedor. A AbacatePay manda o `subscription.cancelled` na hora: com a
 * linha já gravada, o webhook não toma o cancelamento para si (autor
 * errado, acesso cortado antes da hora). Se a API falhar, a linha volta ao
 * que era e o erro sobe. Devolve o fim do período gravado no momento do
 * cancelamento, ou false se outra chamada já tinha cancelado.
 */
async function cancelRow(
  row: SubscriptionRow,
  actor: MemberSubscriptionCanceledBy,
  reason: string
): Promise<{ periodEnd: Date | null } | false> {
  if (!row.abacate_subscription_id) throw new Error("Assinatura sem id na AbacatePay.");

  const admin = createSupabaseAdminClient();
  const canceledAt = new Date().toISOString();
  const { data, error } = await admin
    .from("member_subscriptions")
    .update({
      status: "cancelada",
      canceled_at: canceledAt,
      canceled_by: actor,
      cancel_reason: reason.slice(0, 500),
    })
    .eq("id", row.id)
    .in("status", ["ativa", "inadimplente"])
    .select("status, current_period_end");
  if (error) throw new Error(error.message);
  const updated = data?.[0];
  if (!updated) return false;

  try {
    await getSubscriptionGateway().cancelSubscription(row.abacate_subscription_id);
  } catch (err) {
    // Não cancelou lá: segue cobrando, então a linha volta a ser viva.
    const { error: revertError } = await admin
      .from("member_subscriptions")
      .update({ status: row.status, canceled_at: null, canceled_by: null, cancel_reason: null })
      .eq("id", row.id)
      .eq("status", "cancelada")
      .eq("canceled_at", canceledAt);
    if (revertError) {
      console.error("[assinatura] ALERTA: cancelamento falhou na AbacatePay e a linha não voltou; conferir:", {
        subscriptionId: row.id,
        error: revertError.message,
      });
    }
    throw err;
  }

  return {
    periodEnd: updated.current_period_end ? new Date(updated.current_period_end as string) : null,
  };
}

/**
 * Checkout ainda não pago: o link para de aceitar pagamento e a linha expira,
 * marcada como encerrada pelo criador. Se o membro pagar mesmo assim (o
 * delete falhou ou ele já estava pagando), o sync não ativa: cancela e
 * alerta para o reembolso.
 */
async function expirePendingRow(
  row: SubscriptionRow,
  reason: string
): Promise<SubscriptionRow | null> {
  if (row.abacate_checkout_id) {
    await getSubscriptionGateway()
      .deleteSubscriptionCheckout(row.abacate_checkout_id)
      .catch((err) => console.error("[assinatura] não apagou o checkout pendente:", err));
  }
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("member_subscriptions")
    .update({ status: "expirada", cancel_reason: `${CREATOR_CLOSED_CHECKOUT_PREFIX} ${reason}`.slice(0, 500) })
    .eq("id", row.id)
    .eq("status", "pendente")
    .select("id");
  if (error) throw new Error(error.message);
  if ((data ?? []).length > 0) return null;

  // Mudou de status entre a leitura e agora (o pagamento foi confirmado):
  // devolve a linha viva para ser cancelada como as outras.
  const { data: current, error: reloadError } = await admin
    .from("member_subscriptions")
    .select(SUBSCRIPTION_ROW_COLUMNS)
    .eq("id", row.id)
    .maybeSingle();
  if (reloadError) throw new Error(reloadError.message);
  const reloaded = current as SubscriptionRow | null;
  return reloaded && (reloaded.status === "ativa" || reloaded.status === "inadimplente")
    ? reloaded
    : null;
}

/**
 * Membro cancela a própria assinatura: para de cobrar agora e o acesso segue
 * até o fim do período pago (D13). Cancelar de novo não é erro.
 */
export async function cancelSubscriptionByMember(
  subscriptionId: string,
  userId: string
): Promise<{ activeUntil: Date | null }> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("member_subscriptions")
    .select(SUBSCRIPTION_ROW_COLUMNS)
    .eq("id", subscriptionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as SubscriptionRow | null;
  if (!row || row.user_id !== userId) {
    throw new SubscriptionCancelError("Assinatura não encontrada.", 404);
  }
  const periodEnd = row.current_period_end ? new Date(row.current_period_end) : null;
  if (row.status === "cancelada") return { activeUntil: periodEnd ? withCarryOver(row, periodEnd) : null };
  if (row.status !== "ativa" && row.status !== "inadimplente") {
    throw new SubscriptionCancelError("Essa assinatura não está ativa.", 409);
  }

  const canceled = await cancelRow(row, "membro", "Cancelada pelo membro na Vippin.");
  if (!canceled) return { activeUntil: periodEnd };

  // O período do momento do cancelamento, não o da leitura: uma renovação
  // paga no meio do caminho já estendeu a linha. Em atraso, vale a carência
  // que a tela prometeu (fim do período + RENEWAL_GRACE_DAYS).
  const paidPeriodEnd = canceled.periodEnd ?? periodEnd;
  // Dias trazidos de uma assinatura anterior também estavam pagos.
  const paidUntil = paidPeriodEnd ? withCarryOver(row, paidPeriodEnd) : null;
  const accessUntil =
    row.status === "inadimplente" && paidUntil ? gracePeriodEnd(paidUntil) : paidUntil ?? new Date();
  const grantedUntil = await endSubscriptionMembershipAccess(row, accessUntil, { neverShorten: true });

  const info = await areaInfo(row.area_id);
  await createNotification({
    userId: row.creator_id,
    type: "creator_subscriber_canceled",
    title: "Um assinante cancelou",
    body: `Alguém cancelou a assinatura de ${info.name}.`,
    href: "/painel/membros",
    metadata: { areaId: row.area_id, subscriptionId: row.id, cause: "member" },
  });
  return { activeUntil: grantedUntil ?? accessUntil };
}

export type CreatorCancelCause = "member_removed" | "manual_access" | "area_unpublished";

const CREATOR_CANCEL_REASONS: Record<CreatorCancelCause, string> = {
  member_removed: "O criador removeu o membro da área.",
  manual_access: "O criador passou o acesso para manual (sem cobrança).",
  area_unpublished: "A área de membros saiu do ar.",
};

/**
 * Encerra as assinaturas vivas de uma área (de um membro ou de todos):
 * ativas/inadimplentes são canceladas na AbacatePay; checkouts pendentes
 * deixam de aceitar pagamento. Não mexe na membership (quem chama decide).
 * Devolve quantas assinaturas pagas foram canceladas.
 */
export async function cancelLiveSubscriptions(
  scope: { areaId: string; userId?: string },
  cause: CreatorCancelCause,
  actor: MemberSubscriptionCanceledBy = "criador",
  /** Em segundo plano: para se a área voltar ao ar no meio. */
  options: { stopIfRepublished?: boolean } = {}
): Promise<number> {
  const admin = createSupabaseAdminClient();
  let query = admin
    .from("member_subscriptions")
    .select(SUBSCRIPTION_ROW_COLUMNS)
    .eq("area_id", scope.areaId)
    .in("status", ["pendente", "ativa", "inadimplente"]);
  if (scope.userId) query = query.eq("user_id", scope.userId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  // Retém antes de cancelar: mesmo que algo falhe depois, o repasse do que
  // foi pago e não vai ser usado já não sai no próximo saque.
  const { heldIds, relabeledIds } = await holdChargesAfterCreatorCut(scope, cause);
  try {
    return await cancelEach((data ?? []) as SubscriptionRow[], cause, actor, options.stopIfRepublished === true);
  } catch (error) {
    // Remover falhou (a AbacatePay não cancelou): o membro segue com acesso e
    // pagando. Tirar do ar não volta: a área já saiu e o cron completa.
    if (cause === "member_removed") await undoMemberRemovalHolds(scope.areaId, heldIds, relabeledIds);
    throw error;
  }
}

async function areaStillUnpublished(areaId: string): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("member_areas").select("status").eq("id", areaId).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.status === "draft";
}

/** Quantas assinaturas são canceladas ao mesmo tempo (área grande). */
const CANCEL_CONCURRENCY = 5;

async function cancelEach(
  rows: SubscriptionRow[],
  cause: CreatorCancelCause,
  actor: MemberSubscriptionCanceledBy,
  stopIfRepublished = false
): Promise<number> {
  const infos = new Map<string, Awaited<ReturnType<typeof areaInfo>>>();
  const infoOf = async (areaId: string) => {
    if (!infos.has(areaId)) infos.set(areaId, await areaInfo(areaId));
    return infos.get(areaId)!;
  };

  let canceledCount = 0;
  const failures: { subscriptionId: string; error: unknown }[] = [];
  for (let start = 0; start < rows.length; start += CANCEL_CONCURRENCY) {
    // Tirar do ar em segundo plano: se a área voltou ao ar no meio, para.
    if (stopIfRepublished && rows[start] && !(await areaStillUnpublished(rows[start]!.area_id))) {
      console.warn("[membros] área republicada durante o cancelamento; o resto das assinaturas segue ativo.");
      // A retenção feita no começo (área fora do ar) não vale mais.
      await releaseChargesHeldForUnpublish(rows[start]!.area_id).catch((err) =>
        console.error("[repasse] não liberou a retenção depois da republicação:", err)
      );
      break;
    }
    const chunk = rows.slice(start, start + CANCEL_CONCURRENCY);
    // Uma assinatura com erro não para as outras (senão todas depois dela
    // seguiriam cobradas); as falhas sobem juntas no fim.
    const results = await Promise.allSettled(chunk.map((row) => cancelOne(row, cause, actor, infoOf)));
    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled") {
        if (result.value) canceledCount += 1;
      } else {
        failures.push({ subscriptionId: chunk[index]!.id, error: result.reason });
      }
    }
  }
  if (failures.length > 0) {
    console.error("[assinatura] falha ao cancelar algumas assinaturas:", failures);
    const first = failures[0]!.error;
    throw first instanceof Error ? first : new Error(String(first));
  }
  return canceledCount;
}

async function cancelOne(
  listed: SubscriptionRow,
  cause: CreatorCancelCause,
  actor: MemberSubscriptionCanceledBy,
  infoOf: (areaId: string) => Promise<Awaited<ReturnType<typeof areaInfo>>>
): Promise<boolean> {
  let row = listed;
  if (row.status === "pendente") {
    const activated = await expirePendingRow(row, CREATOR_CANCEL_REASONS[cause]);
    if (!activated) return false;
    row = activated;
  }
  const canceled = await cancelRow(row, actor, CREATOR_CANCEL_REASONS[cause]);
  if (!canceled) return false;

  const info = await infoOf(row.area_id);
  const periodEnd = row.current_period_end ? new Date(row.current_period_end) : null;
  const body =
    cause === "manual_access"
      ? "O criador liberou seu acesso sem cobrança. Não haverá novas cobranças."
      : cause === "area_unpublished"
        ? "A área saiu do ar e a assinatura foi cancelada. Não haverá novas cobranças."
        : "O criador encerrou sua participação na área. Não haverá novas cobranças.";
  await createNotification({
    userId: row.user_id,
    type: "membership_canceled",
    title: `Assinatura cancelada: ${info.name}`,
    body:
      cause === "area_unpublished" && periodEnd && periodEnd > new Date()
        ? `${body} Se a área voltar até ${periodEnd.toLocaleDateString("pt-BR", DATE_PT)}, seu acesso volta junto.`
        : body,
    href: "/my-memberships",
    metadata: { areaId: row.area_id, subscriptionId: row.id, cause },
  });
  return true;
}

/**
 * Cobrança de período ainda em curso. Sem a data de fim (a AbacatePay não
 * mandou o período), conta como em curso: retém e libera pela mesma regra.
 */
function inPeriodFilter(): string {
  return `period_end.is.null,period_end.gt.${new Date().toISOString()}`;
}

/**
 * O criador cortou um acesso já pago (removeu o membro ou tirou a área do
 * ar): as cobranças com período ainda em curso e ainda não repassadas ficam
 * retidas (`held`), para o criador não sacar no D+30 o que o membro pagou e
 * não vai usar. A equipe decide (reembolso proporcional ou liberar) e o
 * ALERTA diz quais. Acesso manual não retém: o membro segue com acesso.
 */
async function holdChargesAfterCreatorCut(
  scope: { areaId: string; userId?: string },
  cause: CreatorCancelCause
): Promise<{ heldIds: string[]; relabeledIds: string[] }> {
  if (cause === "manual_access") return { heldIds: [], relabeledIds: [] };
  const admin = createSupabaseAdminClient();
  let query = admin
    .from("membership_charges")
    .update({ transfer_status: "held", hold_reason: cause })
    .eq("area_id", scope.areaId)
    .eq("status", "paid")
    .in("transfer_status", ["pending", "failed"])
    .or(inPeriodFilter());
  if (scope.userId) query = query.eq("user_id", scope.userId);
  const { data, error } = await query.select("id, user_id, creator_net_cents");
  if (error) throw new Error(error.message);
  const heldIds = (data ?? []).map((row) => row.id as string);
  let relabeledIds: string[] = [];

  try {
    // Repasse do período já pago ao criador (ex.: o ano inteiro de um plano
    // anual, liberado no D+30): não dá para reter; a equipe cobra do criador.
    let sentQuery = admin
      .from("membership_charges")
      .select("id, user_id, creator_net_cents, period_end, abacate_transfer_id")
      .eq("area_id", scope.areaId)
      .eq("status", "paid")
      .eq("transfer_status", "sent")
      .gt("period_end", new Date().toISOString());
    if (scope.userId) sentQuery = sentQuery.eq("user_id", scope.userId);
    const { data: alreadySent, error: sentError } = await sentQuery;
    if (sentError) throw new Error(sentError.message);
    if ((alreadySent ?? []).length > 0) {
      console.error(
        "[repasse] ALERTA: criador cortou acesso de período já repassado; reembolsar o membro e cobrar do criador:",
        { areaId: scope.areaId, cause, charges: alreadySent }
      );
    }

    // Removido com a área fora do ar: a retenção dele deixa de ser "área fora
    // do ar" (que a republicação libera) e passa a "membro removido".
    if (cause === "member_removed" && scope.userId) {
      const { data: relabeled, error: reasonError } = await admin
        .from("membership_charges")
        .update({ hold_reason: "member_removed" })
        .eq("area_id", scope.areaId)
        .eq("user_id", scope.userId)
        .eq("transfer_status", "held")
        .eq("hold_reason", "area_unpublished")
        .select("id");
      if (reasonError) throw new Error(reasonError.message);
      relabeledIds = (relabeled ?? []).map((row) => row.id as string);
    }
  } catch (error) {
    // Falhou depois de reter: nada foi cancelado, então desfaz o que reteve.
    if (cause === "member_removed") await undoMemberRemovalHolds(scope.areaId, heldIds, relabeledIds);
    throw error;
  }
  if ((data ?? []).length > 0) {
    console.error(
      "[repasse] ALERTA: criador cortou acesso já pago; repasse retido até a equipe decidir (reembolso proporcional ou liberar):",
      { areaId: scope.areaId, cause, charges: data }
    );
  }
  return { heldIds, relabeledIds };
}

/**
 * A remoção do membro não aconteceu: o repasse retido volta a ser pagável e
 * as retenções remarcadas voltam a "área fora do ar". Se a área estiver fora
 * do ar agora, o que foi retido fica retido por esse motivo (sem acesso,
 * nada sai até ela voltar).
 */
async function undoMemberRemovalHolds(areaId: string, heldIds: string[], relabeledIds: string[]): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data: area } = await admin.from("member_areas").select("status").eq("id", areaId).maybeSingle();
  const areaOffline = area?.status !== "active";
  if (heldIds.length > 0) {
    const { error } = await admin
      .from("membership_charges")
      .update(areaOffline ? { hold_reason: "area_unpublished" } : { transfer_status: "pending", hold_reason: null })
      .in("id", heldIds)
      .eq("transfer_status", "held")
      .eq("hold_reason", "member_removed")
      .is("abacate_transfer_id", null);
    if (error) console.error("[repasse] não desfez a retenção da remoção que falhou:", error.message);
  }
  if (relabeledIds.length > 0) {
    const { error } = await admin
      .from("membership_charges")
      .update({ hold_reason: "area_unpublished" })
      .in("id", relabeledIds)
      .eq("transfer_status", "held")
      .eq("hold_reason", "member_removed");
    if (error) console.error("[repasse] não devolveu o motivo da retenção:", error.message);
  }
}

/**
 * A área voltou ao ar: o acesso de quem pagou volta junto, então o repasse
 * retido por "área fora do ar" de um período ainda em curso é liberado.
 * Retenções por disputa, por membro removido ou de período já encerrado
 * continuam.
 */
export async function releaseChargesHeldForUnpublish(areaId: string): Promise<number> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("membership_charges")
    .update({ transfer_status: "pending", hold_reason: null })
    .eq("area_id", areaId)
    .eq("status", "paid")
    .eq("transfer_status", "held")
    .eq("hold_reason", "area_unpublished")
    // Já repassada no meio de um saque (a retenção chegou com o Pix saindo):
    // liberar pagaria de novo.
    .is("abacate_transfer_id", null)
    // Só o período que ainda está correndo (mesma regra da retenção): o que
    // acabou com a área fora do ar não foi entregue e segue retido.
    .or(inPeriodFilter())
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length;
}

/** Quantas assinaturas pagas estão vivas na área (para a confirmação na UI). */
export async function countLiveSubscriptions(areaId: string): Promise<number> {
  const admin = createSupabaseAdminClient();
  const { count, error } = await admin
    .from("member_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("area_id", areaId)
    .in("status", ["ativa", "inadimplente"]);
  if (error) throw new Error(error.message);
  return count ?? 0;
}
