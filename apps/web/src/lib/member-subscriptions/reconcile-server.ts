import "server-only";

import { CHECKOUT_REUSE_HOURS } from "@vippin/core/domain/member-subscription";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { getSubscriptionGateway } from "@vippin/supabase/factories/payment-factory";
import { createNotification } from "@/lib/notifications/dispatch";
import {
  processAbacatePayEvent,
  type WebhookPayload,
} from "@/lib/payments/abacatepay-events";
import { cancelLiveSubscriptions } from "./cancel-server";
import { areaInfo, syncMemberSubscription } from "./sync-server";

/**
 * Conciliação diária das assinaturas (cron `daily-payments`). Não cobra
 * nada: só sincroniza com a AbacatePay o que um webhook perdido ou uma função
 * que caiu deixou para trás. Cada parte limita o lote e segue mesmo se outra
 * falhar.
 */

/** Igual à reserva da rota do webhook (`claim_payment_webhook_event`). */
const LEASE_SECONDS = 90;
const BATCH = 50;
/** Quantas páginas de memberships vencidas a conciliação olha por rodada. */
const MAX_PAGES = 20;
/** Por quantos dias uma assinatura cancelada aqui ainda é relida na AbacatePay. */
const RECENT_CANCEL_DAYS = 3;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Eventos mais velhos que isso ficam para conferência manual. */
const INBOX_MAX_AGE_DAYS = 30;

export interface ReconcileResult {
  events: { processed: number; failed: number };
  pendingExpired: number;
  synced: number;
  membershipsExpired: number;
  unpublishedCanceled: number;
  errors: string[];
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Eventos da caixa de entrada não processados com a reserva vencida (a
 * função caiu, ou as novas tentativas da AbacatePay acabaram antes de dar
 * certo). Reserva cada um como o webhook faz, então não corre junto com uma
 * entrega que chegue agora.
 */
/**
 * Limita a conciliação a uma área (testes de integração, para não mexer no
 * resto do banco). Sem escopo, como no cron, olha tudo.
 */
export interface ReconcileScope {
  areaId?: string;
}

type AreaFilterable = { eq(column: string, value: string): unknown };

/** Aplica o escopo de área a uma consulta. */
function scoped<T>(query: T, scope: ReconcileScope): T {
  return scope.areaId
    ? ((query as unknown as AreaFilterable).eq("area_id", scope.areaId) as T)
    : query;
}

async function reprocessInbox(result: ReconcileResult, scope: ReconcileScope): Promise<void> {
  // A caixa de entrada não tem área: com escopo, fica de fora.
  if (scope.areaId) return;
  const admin = createSupabaseAdminClient();
  const leaseLimit = new Date(Date.now() - LEASE_SECONDS * 1000).toISOString();
  const { data: events, error } = await admin
    .from("payment_webhook_events")
    .select("id, event, payload")
    .is("processed_at", null)
    .not("payload", "is", null)
    .or(`processing_started_at.is.null,processing_started_at.lt.${leaseLimit}`)
    .gte("received_at", new Date(Date.now() - INBOX_MAX_AGE_DAYS * DAY_MS).toISOString())
    .order("received_at", { ascending: true })
    .limit(BATCH);
  if (error) throw new Error(error.message);

  for (const event of events ?? []) {
    const { data: claims, error: claimError } = await admin.rpc("claim_payment_webhook_event", {
      p_id: event.id,
      p_event: event.event,
      p_payload: event.payload,
      p_lease_seconds: LEASE_SECONDS,
    });
    if (claimError) throw new Error(claimError.message);
    const claim = (claims as { claimed: boolean }[] | null)?.[0];
    if (!claim?.claimed) continue;

    try {
      await processAbacatePayEvent(event.payload as WebhookPayload);
      await admin
        .from("payment_webhook_events")
        .update({ processed_at: new Date().toISOString(), processing_started_at: null, last_error: null })
        .eq("id", event.id);
      result.events.processed += 1;
    } catch (err) {
      result.events.failed += 1;
      await admin
        .from("payment_webhook_events")
        .update({ processing_started_at: null, last_error: message(err).slice(0, 2000) })
        .eq("id", event.id);
    }
  }
}

/** Checkouts não pagos além do prazo de reaproveitamento: relê (pode ter sido pago) e expira. */
async function expireStalePending(result: ReconcileResult, scope: ReconcileScope): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data: rows, error } = await scoped(
    admin.from("member_subscriptions").select("id, abacate_checkout_id"),
    scope
  )
    .eq("status", "pendente")
    .lt("created_at", new Date(Date.now() - CHECKOUT_REUSE_HOURS * HOUR_MS).toISOString())
    .limit(BATCH);
  if (error) throw new Error(error.message);

  for (const row of rows ?? []) {
    try {
      const synced = await syncMemberSubscription(row.id as string);
      if (synced.status !== "pendente") continue;
      if (row.abacate_checkout_id) {
        await getSubscriptionGateway()
          .deleteSubscriptionCheckout(row.abacate_checkout_id as string)
          .catch((err) => console.error("[assinatura] não apagou o checkout vencido:", err));
      }
      const { data, error: updateError } = await admin
        .from("member_subscriptions")
        .update({ status: "expirada" })
        .eq("id", row.id)
        .eq("status", "pendente")
        .select("id");
      if (updateError) throw new Error(updateError.message);
      result.pendingExpired += (data ?? []).length;
    } catch (err) {
      result.errors.push(`pendente ${row.id}: ${message(err)}`);
    }
  }
}

/**
 * Assinaturas em curso perto do fim do período (ou já passadas): relê na
 * AbacatePay. Pega cancelamento e renovação cujo webhook não chegou.
 */
async function syncDueSubscriptions(result: ReconcileResult, scope: ReconcileScope): Promise<void> {
  const admin = createSupabaseAdminClient();
  const now = Date.now();
  // Em curso perto do fim do período, ou canceladas há pouco (o cancelamento
  // na AbacatePay pode não ter acontecido). Rodízio por `last_reconciled_at`:
  // as que ficam dias nesse estado não prendem o lote.
  const { data: rows, error } = await scoped(admin.from("member_subscriptions").select("id"), scope)
    .or(
      [
        `and(status.in.(ativa,inadimplente),or(current_period_end.is.null,current_period_end.lt.${new Date(now + DAY_MS).toISOString()}))`,
        `and(status.eq.cancelada,abacate_subscription_id.not.is.null,canceled_at.gt.${new Date(now - RECENT_CANCEL_DAYS * DAY_MS).toISOString()})`,
      ].join(",")
    )
    .order("last_reconciled_at", { ascending: true, nullsFirst: true })
    .limit(BATCH);
  if (error) throw new Error(error.message);

  for (const row of rows ?? []) {
    try {
      await syncMemberSubscription(row.id as string);
      result.synced += 1;
    } catch (err) {
      result.errors.push(`assinatura ${row.id}: ${message(err)}`);
    } finally {
      await admin
        .from("member_subscriptions")
        .update({ last_reconciled_at: new Date().toISOString() })
        .eq("id", row.id);
    }
  }
}

/**
 * Membership de assinatura com o prazo vencido passa a `expirada` (o acesso
 * já tinha acabado). Enquanto a assinatura segue viva na AbacatePay (ainda
 * tentando cobrar), não: o membro continua vendo "Trocar cartão" e o
 * cancelamento ou a renovação resolvem.
 */
async function expireEndedMemberships(result: ReconcileResult, scope: ReconcileScope): Promise<void> {
  const admin = createSupabaseAdminClient();
  // Página por página: quem ainda tem assinatura viva é pulado sem travar a
  // fila (um `limit` antes do filtro poderia devolver sempre os mesmos).
  const ids: string[] = [];
  const now = new Date().toISOString();
  for (let page = 0; page < MAX_PAGES && ids.length < BATCH; page += 1) {
    const { data: candidates, error: listError } = await scoped(
      admin.from("memberships").select("id, area_id, user_id"),
      scope
    )
      .eq("source", "subscription")
      .in("status", ["ativa", "inadimplente"])
      .lt("active_until", now)
      .order("active_until", { ascending: true })
      .order("id", { ascending: true })
      .range(page * BATCH, page * BATCH + BATCH - 1);
    if (listError) throw new Error(listError.message);
    if (!candidates || candidates.length === 0) break;

    for (const candidate of candidates) {
      const { count, error } = await admin
        .from("member_subscriptions")
        .select("id", { count: "exact", head: true })
        .eq("area_id", candidate.area_id)
        .eq("user_id", candidate.user_id)
        .in("status", ["ativa", "inadimplente"]);
      if (error) throw new Error(error.message);
      if (!count) ids.push(candidate.id as string);
    }
    if (candidates.length < BATCH) break;
  }
  if (ids.length === 0) return;

  const { data: rows, error } = await admin
    .from("memberships")
    .update({ status: "expirada" })
    .in("id", ids)
    .in("status", ["ativa", "inadimplente"])
    .lt("active_until", new Date().toISOString())
    .select("id, area_id, user_id");
  if (error) throw new Error(error.message);

  for (const row of rows ?? []) {
    result.membershipsExpired += 1;
    try {
      const info = await areaInfo(row.area_id as string);
      await createNotification({
        userId: row.user_id as string,
        type: "membership_expired",
        title: `Seu acesso a ${info.name} acabou`,
        body: "Para voltar, assine de novo na página da área.",
        href: info.slug ? `/@${info.slug}/membros` : "/my-memberships",
        metadata: { areaId: row.area_id, membershipId: row.id },
      });
    } catch (err) {
      result.errors.push(`aviso de expiração ${row.id}: ${message(err)}`);
    }
  }
}

/**
 * Assinaturas vivas em área fora do ar: a rota de status já cancela, isto
 * pega o que falhou lá (ou uma mudança de status feita direto no banco).
 */
async function cancelInUnpublishedAreas(result: ReconcileResult, scope: ReconcileScope): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data: rows, error } = await scoped(
    admin.from("member_subscriptions").select("area_id, member_areas!inner ( status )"),
    scope
  )
    .in("status", ["pendente", "ativa", "inadimplente"])
    .eq("member_areas.status", "draft")
    .limit(BATCH);
  if (error) throw new Error(error.message);

  const areaIds = [...new Set((rows ?? []).map((row) => row.area_id as string))];
  for (const areaId of areaIds) {
    try {
      result.unpublishedCanceled += await cancelLiveSubscriptions(
        { areaId },
        "area_unpublished",
        "sistema"
      );
    } catch (err) {
      result.errors.push(`área fora do ar ${areaId}: ${message(err)}`);
    }
  }
}

export async function reconcileMemberSubscriptions(scope: ReconcileScope = {}): Promise<ReconcileResult> {
  const result: ReconcileResult = {
    events: { processed: 0, failed: 0 },
    pendingExpired: 0,
    synced: 0,
    membershipsExpired: 0,
    unpublishedCanceled: 0,
    errors: [],
  };
  // A ordem importa: eventos primeiro (podem renovar ou cancelar), depois a
  // releitura na AbacatePay, e só então expira quem ficou sem prazo.
  const steps: [string, (r: ReconcileResult, s: ReconcileScope) => Promise<void>][] = [
    ["caixa de entrada", reprocessInbox],
    ["checkouts pendentes", expireStalePending],
    ["assinaturas no fim do período", syncDueSubscriptions],
    ["áreas fora do ar", cancelInUnpublishedAreas],
    ["memberships vencidas", expireEndedMemberships],
  ];
  for (const [name, step] of steps) {
    try {
      await step(result, scope);
    } catch (err) {
      result.errors.push(`${name}: ${message(err)}`);
    }
  }
  if (result.errors.length > 0) {
    console.error("[assinatura] conciliação com erros:", result.errors);
  }
  return result;
}
