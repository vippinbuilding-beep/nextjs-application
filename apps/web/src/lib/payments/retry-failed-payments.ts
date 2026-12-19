import "server-only";

import { randomUUID } from "crypto";

import type { PixKeyType } from "@vippin/core/models/user";
import { SupabaseAskMeQuestionRepository } from "@vippin/supabase/infrastructure/supabase/supabase-ask-me-repository";
import {
  notifyCreatorWithdrawFailed,
  notifyCreatorWithdrawSent,
  notifyPixTransferSent,
} from "@/lib/notifications/dispatch";
import { refundAskMeQuestion } from "@/lib/payments/ask-me-finalize";
import { creatorWithdrawNetCents, pixSendGrossCents } from "@/lib/payments/split";
import {
  countFailedMembershipParcels,
  listFailedMembershipChargePayouts,
  markMembershipChargesFailed,
  markMembershipChargesSent,
} from "@/lib/payments/membership-payouts";
import {
  holdAfterUnknownPix,
  isClearPixRejection,
  recordPayoutSent,
  withCreatorPayoutLock,
} from "@/lib/payments/payout-lock";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { getOrderRepository, getPaymentGateway } from "@vippin/supabase/factories/payment-factory";

const BATCH_LIMIT = 100;
const MIN_RETRY_AGE_MS = 5 * 60 * 1000;

const NON_RETRYABLE_ERRORS = new Set([
  "Criador sem chave PIX cadastrada.",
  "Cobrança PIX ausente para estorno.",
  "Cadastre sua chave PIX em Editar perfil antes de sacar.",
]);

export interface RetryFailedPaymentsSummary {
  askMeRefundsRetried: number;
  askMeRefundsSucceeded: number;
  creatorRepassesRetried: number;
  creatorRepassesSucceeded: number;
}

interface CreatorFailedBatch {
  creatorId: string;
  orderIds: string[];
  askMeQuestionIds: string[];
  recordingIds: string[];
  membershipChargeIds: string[];
  netCents: number;
}

/**
 * Retries only failed PIX operations — ask-me refunds to askers and creator
 * repasses for product sales / answered Me Pergunte / member subscriptions. Does not process new
 * pending payouts (creators withdraw manually).
 */
/**
 * Limita as novas tentativas a um criador (testes de integração, para não
 * mexer no resto do banco). Sem escopo, como no cron, olha tudo.
 */
export interface RetryScope {
  creatorId?: string;
}

export async function runRetryFailedPayments(
  scope: RetryScope = {}
): Promise<RetryFailedPaymentsSummary> {
  const admin = createSupabaseAdminClient();
  const orderRepo = getOrderRepository();
  const askMeRepo = new SupabaseAskMeQuestionRepository(admin);
  const gateway = getPaymentGateway();

  const summary: RetryFailedPaymentsSummary = {
    askMeRefundsRetried: 0,
    askMeRefundsSucceeded: 0,
    creatorRepassesRetried: 0,
    creatorRepassesSucceeded: 0,
  };

  // Estornos do Me pergunte não são de criador: com escopo, ficam de fora.
  const failedRefunds = scope.creatorId
    ? []
    : await askMeRepo.listFailedRefunds(BATCH_LIMIT, MIN_RETRY_AGE_MS);

  for (const question of failedRefunds) {
    if (question.transferError && NON_RETRYABLE_ERRORS.has(question.transferError)) {
      continue;
    }

    summary.askMeRefundsRetried += 1;
    const reason =
      question.responseDeadlineAt &&
      question.responseDeadlineAt.getTime() < Date.now()
        ? "expired"
        : "declined";
    const result = await refundAskMeQuestion(question.id, reason);
    if (result?.transferStatus === "refunded") {
      summary.askMeRefundsSucceeded += 1;
    }
  }

  const [failedOrders, failedAskMeRepasses, failedCharges, recordings] = await Promise.all([
    orderRepo.listFailedCreatorRepasses(BATCH_LIMIT, MIN_RETRY_AGE_MS),
    askMeRepo.listFailedCreatorRepasses(BATCH_LIMIT, MIN_RETRY_AGE_MS),
    listFailedMembershipChargePayouts(admin, BATCH_LIMIT, MIN_RETRY_AGE_MS, scope.creatorId),
    admin.from("recording_purchases").select("id,creatorId:creator_id,creatorAmountCents:creator_amount_cents")
      .eq("status", "paid").eq("transfer_status", "failed")
      .lt("updated_at", new Date(Date.now() - MIN_RETRY_AGE_MS).toISOString())
      .order("updated_at").limit(BATCH_LIMIT).throwOnError(),
  ]);

  const ofScope = <T extends { creatorId: string }>(items: T[]) =>
    scope.creatorId ? items.filter((item) => item.creatorId === scope.creatorId) : items;
  const batches = groupFailedByCreator(
    ofScope(failedOrders),
    ofScope(failedAskMeRepasses),
    ofScope(failedCharges),
    ofScope(recordings.data)
  );

  for (const batch of batches.values()) {
    // Um saque por criador por vez: o saque manual e esta nova tentativa não
    // podem mandar o mesmo saldo duas vezes. Dentro da reserva, confere que o
    // lote continua falho (um saque manual pode ter acabado de enviá-lo).
    await withCreatorPayoutLock(batch.creatorId, async (lock) => {
      if (!(await batchStillFailed(admin, batch))) return;
      if (batch.netCents <= 0) return;

      summary.creatorRepassesRetried += 1;
      const withdrawNetCents = creatorWithdrawNetCents(batch.netCents);

      if (withdrawNetCents < 100) return;

      const { data: profile, error: profileError } = await admin
        .from("profiles")
        .select("pix_key, pix_key_type")
        .eq("id", batch.creatorId)
        .maybeSingle();

      if (profileError || !profile?.pix_key || !profile.pix_key_type) {
        const message = "Criador sem chave PIX cadastrada.";
        await markCreatorBatchFailed(admin, batch, message);
        await notifyCreatorWithdrawFailed({
          creatorId: batch.creatorId,
          netCents: withdrawNetCents,
          orderCount: batch.orderIds.length,
          askMeCount: batch.askMeQuestionIds.length,
          recordingCount: batch.recordingIds.length,
          membershipCount: batch.membershipChargeIds.length,
          error: message,
        });
        return;
      }

      let transfer: { id: string };
      const externalId = `retry-${batch.creatorId}-${randomUUID()}`;
      // Intenção gravada antes do Pix (ver payout-lock.ts).
      try {
        await lock.beginPix(externalId);
      } catch (err) {
        console.error("[repasse] não reservou o repasse; fica para a próxima rodada:", err);
        return;
      }
      try {
        transfer = await gateway.sendPix({
          amountCents: pixSendGrossCents(withdrawNetCents),
          externalId,
          description: "Repasse Vippin (retry)",
          pixKey: profile.pix_key,
          pixKeyType: profile.pix_key_type.toUpperCase() as PixKeyType,
        });
      } catch (err) {
        if (!isClearPixRejection(err)) {
          await holdAfterUnknownPix({ creatorId: batch.creatorId, externalId }, err);
          return;
        }
        await lock.settle();
        const message = err instanceof Error ? err.message : "Falha no repasse PIX.";
        await markCreatorBatchFailed(admin, batch, message);
        await notifyCreatorWithdrawFailed({
          creatorId: batch.creatorId,
          netCents: withdrawNetCents,
          orderCount: batch.orderIds.length,
          askMeCount: batch.askMeQuestionIds.length,
          recordingCount: batch.recordingIds.length,
          membershipCount: batch.membershipChargeIds.length,
          error: message,
        });
        return;
      }

      // O dinheiro saiu: daqui em diante nada marca o lote como falho.
      await recordPayoutSent(
        () => markCreatorBatchSent(admin, batch, transfer.id),
        { creatorId: batch.creatorId, transferId: transfer.id },
        lock
      );
      summary.creatorRepassesSucceeded += 1;

      try {
        const kinds = [batch.orderIds, batch.askMeQuestionIds, batch.membershipChargeIds, batch.recordingIds].filter(
          (ids) => ids.length > 0
        ).length;
        if (kinds > 1 || batch.membershipChargeIds.length > 0 || batch.recordingIds.length > 0) {
          await notifyCreatorWithdrawSent({
            creatorId: batch.creatorId,
            netCents: withdrawNetCents,
            orderCount: batch.orderIds.length,
            askMeCount: batch.askMeQuestionIds.length,
            recordingCount: batch.recordingIds.length,
            membershipCount: batch.membershipChargeIds.length,
          });
        } else if (batch.orderIds.length > 0) {
          await notifyPixTransferSent({
            creatorId: batch.creatorId,
            kind: "order",
            entityId: batch.orderIds[0],
            amountCents: withdrawNetCents,
            label: `${batch.orderIds.length} venda(s)`,
          });
        } else {
          await notifyPixTransferSent({
            creatorId: batch.creatorId,
            kind: "ask_me",
            entityId: batch.askMeQuestionIds[0],
            amountCents: withdrawNetCents,
            label: `${batch.askMeQuestionIds.length} Me pergunte`,
          });
        }
      } catch (err) {
        console.error("[repasse] aviso de repasse não enviado:", err);
      }
    });
  }

  return summary;
}

/** Todos os itens do lote ainda estão com o repasse falho (nada foi enviado no meio). */
async function batchStillFailed(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  batch: CreatorFailedBatch
): Promise<boolean> {
  const checks: [string, string[]][] = [
    ["orders", batch.orderIds],
    ["ask_me_questions", batch.askMeQuestionIds],
    ["recording_purchases", batch.recordingIds],
  ];
  for (const [table, ids] of checks) {
    if (ids.length === 0) continue;
    const { count, error } = await admin
      .from(table)
      .select("id", { count: "exact", head: true })
      .in("id", ids)
      .match(table === "recording_purchases" ? { status: "paid" } : {})
      .eq("transfer_status", "failed");
    if (error) throw new Error(error.message);
    if ((count ?? 0) !== ids.length) return false;
  }
  // Assinaturas: os ids são das parcelas de repasse.
  if (
    batch.membershipChargeIds.length > 0 &&
    (await countFailedMembershipParcels(admin, batch.membershipChargeIds)) !== batch.membershipChargeIds.length
  ) {
    return false;
  }
  return true;
}

function groupFailedByCreator(
  orders: { id: string; creatorId: string; creatorAmountCents: number }[],
  questions: { id: string; creatorId: string; creatorAmountCents: number }[],
  charges: { id: string; creatorId: string; creatorNetCents: number }[],
  recordings: { id: string; creatorId: string; creatorAmountCents: number }[]
): Map<string, CreatorFailedBatch> {
  const batches = new Map<string, CreatorFailedBatch>();

  function add(item: { id: string; creatorId: string }, amount: number,
    key: "orderIds" | "askMeQuestionIds" | "membershipChargeIds" | "recordingIds") {
    const batch: CreatorFailedBatch = batches.get(item.creatorId) ?? {
      creatorId: item.creatorId, orderIds: [], askMeQuestionIds: [], membershipChargeIds: [],
      recordingIds: [], netCents: 0,
    };
    batch[key].push(item.id);
    batch.netCents += amount;
    batches.set(item.creatorId, batch);
  }
  for (const order of orders) add(order, order.creatorAmountCents, "orderIds");
  for (const question of questions) add(question, question.creatorAmountCents, "askMeQuestionIds");
  for (const charge of charges) add(charge, charge.creatorNetCents, "membershipChargeIds");
  for (const recording of recordings) add(recording, recording.creatorAmountCents, "recordingIds");

  return batches;
}

async function markCreatorBatchSent(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  batch: CreatorFailedBatch,
  transferId: string
): Promise<void> {
  const patch = {
    transfer_status: "sent",
    abacate_transfer_id: transferId,
    transfer_error: null,
  };

  if (batch.orderIds.length > 0) {
    const { error } = await admin
      .from("orders")
      .update(patch)
      .in("id", batch.orderIds);
    if (error) throw new Error(error.message);
  }

  if (batch.askMeQuestionIds.length > 0) {
    const { error } = await admin
      .from("ask_me_questions")
      .update(patch)
      .in("id", batch.askMeQuestionIds);
    if (error) throw new Error(error.message);
  }

  if (batch.recordingIds.length) {
    await admin.from("recording_purchases").update(patch).in("id", batch.recordingIds).throwOnError();
  }
  await markMembershipChargesSent(admin, batch.membershipChargeIds, transferId);
}

async function markCreatorBatchFailed(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  batch: CreatorFailedBatch,
  message: string
): Promise<void> {
  const patch = {
    transfer_status: "failed",
    transfer_error: message,
  };

  if (batch.orderIds.length > 0) {
    await admin.from("orders").update(patch).in("id", batch.orderIds);
  }
  if (batch.askMeQuestionIds.length > 0) {
    await admin.from("ask_me_questions").update(patch).in("id", batch.askMeQuestionIds);
  }
  if (batch.recordingIds.length) {
    await admin.from("recording_purchases").update(patch).in("id", batch.recordingIds).throwOnError();
  }
  await markMembershipChargesFailed(admin, batch.membershipChargeIds, message);
}
