import type { NextRequest } from "next/server";

import { isCronAuthorized } from "@/lib/cron/auth";
import { runEmailOutbox } from "@/lib/email/notification-emails";
import { runMemberEventEmails } from "@/lib/member-events/event-emails";
import { runAskMeDeadlineReminders, runAskMeExpirations } from "@/lib/payments/ask-me-finalize";
import { runOpenReturnsReminder } from "@/lib/alerts/return-alert";
import { runEscrowJobs } from "@/lib/payments/escrow";
import { runRetryFailedPayments } from "@/lib/payments/retry-failed-payments";
import { runShippingBalanceCheck } from "@/lib/shipping/balance-alert";
import { runShippingSync } from "@/lib/shipping/sync-tracking";
import { reconcileMemberSubscriptions } from "@/lib/member-subscriptions/reconcile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Daily cron (Hobby-compatible): expires overdue Me Pergunte questions and
 * reminds creators of questions due within 48h,
 * retries failed PIX refunds/repasses, syncs shipment tracking and applies the
 * physical-product escrow rules, and alerts the team on Discord when the
 * Melhor Carteira balance is low or while buyer returns are still open. Also
 * reconciles member-area subscriptions with AbacatePay and retries
 * transactional e-mails that failed. Schedule via vercel.json in UTC.
 */
export async function GET(request: NextRequest) {
  if (!isCronAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [expirations, retries] = await Promise.all([
    runAskMeExpirations(),
    runRetryFailedPayments(),
  ]);

  // After expirations, so an already-refunded question is never reminded.
  const askMeReminders = await runAskMeDeadlineReminders().catch((err) => ({
    error: err instanceof Error ? err.message : String(err),
  }));

  // Physical products: tracking sync first, then escrow rules (release/refund).
  const tracking = await runShippingSync().catch((err) => ({
    error: err instanceof Error ? err.message : String(err),
  }));
  const escrow = await runEscrowJobs().catch((err) => ({
    error: err instanceof Error ? err.message : String(err),
  }));

  const shippingBalance = await runShippingBalanceCheck().catch((err) => ({
    error: err instanceof Error ? err.message : String(err),
  }));

  const openReturns = await runOpenReturnsReminder().catch((err) => ({
    error: err instanceof Error ? err.message : String(err),
  }));

  const memberSubscriptions = await reconcileMemberSubscriptions().catch((err) => ({
    error: err instanceof Error ? err.message : String(err),
  }));

  // Reserva do pg_cron (a cada 5 min): agenda da área de membros. Isolado no
  // catch: antes da migration 20270201 a coluna não existe e não pode parar o
  // resto (e-mails de produto físico).
  const memberEventEmails = await runMemberEventEmails().catch((err) => ({
    error: err instanceof Error ? err.message : String(err),
  }));

  // Last: the jobs above may have just queued e-mails; this retries what failed.
  const emails = await runEmailOutbox().catch((err) => ({
    error: err instanceof Error ? err.message : String(err),
  }));

  return Response.json({
    expirations,
    askMeReminders,
    retries,
    tracking,
    escrow,
    shippingBalance,
    openReturns,
    memberSubscriptions,
    memberEventEmails,
    emails,
  });
}

export async function POST(request: NextRequest) {
  return GET(request);
}
