import "server-only";

import type { NotificationType } from "@vippin/core/models/notification";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { renderEmail, type EmailContent } from "@/lib/email/layout";
import { isEmailEnabled, sendEmail } from "@/lib/email/resend";
import { RETURN_WINDOW_DAYS, siteUrl } from "@/lib/shipping/config";

/**
 * E-mails transacionais: só o que pede uma ação ou envolve dinheiro.
 *
 * Todo e-mail sai de uma notificação in-app (`createNotification`): o texto
 * (título + corpo) é o mesmo do sino, com um botão para a tela certa. Para
 * ligar/desligar um e-mail, mexa só em `EMAIL_RULES`. Tipos fora da lista
 * continuam só no app (Pix gerado, etiqueta pronta para o comprador, saque que
 * o próprio criador pediu, comentários, perfil...).
 *
 * Garantias:
 *   - um e-mail por evento: `dedupe_key` único na `email_outbox` + o mesmo
 *     valor como Idempotency-Key na Resend;
 *   - nunca quebra o fluxo que notificou (tudo em try/catch, só loga);
 *   - o que falhar é reenviado pelo cron diário (`runEmailOutbox`).
 */

// Mesmos caminhos de lib/notifications/shipping-events.ts. Repetidos aqui de
// propósito: importar de lá criaria um ciclo (shipping-events → dispatch → aqui).
const BUYER_ORDERS_PATH = "/my-orders";
const CREATOR_FINANCE_PATH = "/painel/financeiro";

const MAX_ATTEMPTS = 5;
const RETRY_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
const RETRY_BATCH = 50;

export interface NotificationEmailInput {
  notificationId: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  href?: string;
  metadata?: Record<string, unknown>;
}

interface EmailRule {
  /** Filtro extra quando o mesmo tipo vai para comprador e criador. */
  when?: (n: NotificationEmailInput) => boolean;
  cta: string | ((n: NotificationEmailInput) => string);
  /** Troca o link da notificação (ex.: "/" genérico). */
  href?: (n: NotificationEmailInput) => string | undefined;
  extra?: (n: NotificationEmailInput) => string[];
  note?: (n: NotificationEmailInput) => string | undefined;
}

const isBuyer = (n: NotificationEmailInput) => n.href === BUYER_ORDERS_PATH;

export const EMAIL_RULES: Partial<Record<NotificationType, EmailRule>> = {
  // ── Comprador ──────────────────────────────────────────────────────────────
  physical_order_paid: {
    cta: "Ver meu pedido",
    extra: () => ["Quando o pacote for postado, você recebe outro e-mail com o código de rastreio."],
  },
  shipment_posted: {
    cta: "Acompanhar pedido",
  },
  shipment_delivered: {
    // O criador também recebe "Entrega confirmada" no app; por e-mail, só o comprador.
    when: isBuyer,
    cta: "Ver meu pedido",
    note: () =>
      `Algo veio errado? Você pode pedir a devolução em até ${RETURN_WINDOW_DAYS} dias pela página Meus pedidos.`,
  },
  order_refunded: {
    cta: (n) => (isBuyer(n) ? "Ver meu pedido" : "Ver envios"),
    note: (n) => (isBuyer(n) ? "O valor volta para a conta usada no pagamento Pix." : undefined),
  },

  // ── Criador ────────────────────────────────────────────────────────────────
  physical_sale: {
    cta: "Preparar envio",
    note: () => "Se o envio não for preparado no prazo, o comprador é reembolsado automaticamente.",
  },
  shipment_deadline_soon: {
    cta: "Abrir meus envios",
  },
  shipment_problem: {
    cta: "Ver envio",
  },
  order_return_requested: {
    cta: "Ver pedido",
  },
  order_released: {
    cta: "Ir para o financeiro",
    href: () => CREATOR_FINANCE_PATH,
  },
  pix_transfer_sent: {
    // Saque manual: o criador acabou de pedir e já vê o resultado na tela.
    when: (n) => n.metadata?.kind !== "manual_withdraw",
    cta: "Ver financeiro",
    href: (n) => (n.href && n.href !== "/" ? n.href : CREATOR_FINANCE_PATH),
  },
  pix_transfer_failed: {
    cta: "Revisar dados para receber",
  },

  // ── Me pergunte ────────────────────────────────────────────────────────────
  ask_me_new_question: {
    cta: "Responder pergunta",
  },
  ask_me_deadline_soon: {
    cta: "Responder pergunta",
  },
  ask_me_answered: {
    cta: "Ver resposta",
  },
  ask_me_refunded: {
    cta: "Ver minhas perguntas",
  },
};

function entityId(n: NotificationEmailInput): string {
  const meta = n.metadata ?? {};
  for (const key of ["orderId", "questionId", "entityId"] as const) {
    const value = meta[key];
    if (typeof value === "string" && value) return value;
  }
  // Sem entidade (ex.: repasse semanal em lote): cada notificação é um evento.
  return `notification:${n.notificationId}`;
}

export function emailDedupeKey(n: NotificationEmailInput): string {
  return `${n.type}/${n.userId}/${entityId(n)}`;
}

function buildContent(n: NotificationEmailInput, rule: EmailRule): EmailContent {
  const path = rule.href?.(n) ?? n.href ?? "/";
  const url = siteUrl(path);
  const label = typeof rule.cta === "function" ? rule.cta(n) : rule.cta;
  return {
    title: n.title,
    paragraphs: [n.body, ...(rule.extra?.(n) ?? [])],
    cta: url ? { label, url } : undefined,
    note: rule.note?.(n),
  };
}

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

async function resolveRecipientEmail(admin: AdminClient, userId: string): Promise<string | null> {
  const { data } = await admin.from("profiles").select("email").eq("id", userId).maybeSingle();
  const fromProfile = (data as { email?: string | null } | null)?.email?.trim();
  if (fromProfile) return fromProfile;

  const { data: authUser } = await admin.auth.admin.getUserById(userId);
  return authUser?.user?.email?.trim() || null;
}

interface OutboxRow {
  id: string;
  dedupe_key: string;
  to_email: string;
  subject: string;
  html: string;
  text_body: string;
  attempts: number;
}

async function deliver(admin: AdminClient, row: OutboxRow): Promise<boolean> {
  const result = await sendEmail({
    to: row.to_email,
    subject: row.subject,
    html: row.html,
    text: row.text_body,
    idempotencyKey: row.dedupe_key,
  });
  const attempts = row.attempts + 1;

  const patch = result.ok
    ? {
        status: "sent",
        attempts,
        sent_at: new Date().toISOString(),
        provider_message_id: result.id,
        last_error: null,
      }
    : {
        status: "failed",
        // Erro que não se resolve repetindo (chave, domínio, endereço): para aqui.
        attempts: result.retryable ? attempts : Math.max(attempts, MAX_ATTEMPTS),
        last_error: result.error,
      };

  const { error } = await admin.from("email_outbox").update(patch).eq("id", row.id);
  if (error) console.error("[email] failed to update outbox:", row.id, error.message);
  if (!result.ok) console.error("[email] send failed:", row.dedupe_key, result.error);
  return result.ok;
}

/**
 * Chamado por `createNotification` depois de gravar a notificação. Enfileira
 * (uma vez por evento) e tenta mandar na hora. Nunca lança.
 */
export async function sendNotificationEmail(n: NotificationEmailInput): Promise<void> {
  try {
    if (!isEmailEnabled()) return;
    const rule = EMAIL_RULES[n.type];
    if (!rule || (rule.when && !rule.when(n))) return;

    const admin = createSupabaseAdminClient();
    const to = await resolveRecipientEmail(admin, n.userId);
    if (!to) {
      console.warn("[email] user without email, skipping:", n.userId, n.type);
      return;
    }

    const rendered = renderEmail(buildContent(n, rule));
    const { data, error } = await admin
      .from("email_outbox")
      .upsert(
        {
          dedupe_key: emailDedupeKey(n),
          user_id: n.userId,
          notification_type: n.type,
          to_email: to,
          subject: rendered.subject.slice(0, 300),
          html: rendered.html,
          text_body: rendered.text,
        },
        { onConflict: "dedupe_key", ignoreDuplicates: true }
      )
      .select("id, dedupe_key, to_email, subject, html, text_body, attempts");

    if (error) {
      console.error("[email] failed to enqueue:", n.type, error.message);
      return;
    }
    const row = (data as OutboxRow[] | null)?.[0];
    // Sem linha = já existia (evento repetido): nada a fazer.
    if (!row) return;

    await deliver(admin, row);
  } catch (err) {
    console.error("[email] unexpected error:", err instanceof Error ? err.message : err);
  }
}

export interface EmailOutboxSummary {
  retried: number;
  sent: number;
  failed: number;
}

/** Reenvia o que ficou pendente ou falhou (cron diário). */
export async function runEmailOutbox(now = new Date()): Promise<EmailOutboxSummary> {
  const summary: EmailOutboxSummary = { retried: 0, sent: 0, failed: 0 };
  if (!isEmailEnabled()) return summary;

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("email_outbox")
    .select("id, dedupe_key, to_email, subject, html, text_body, attempts")
    .in("status", ["pending", "failed"])
    .lt("attempts", MAX_ATTEMPTS)
    .gte("created_at", new Date(now.getTime() - RETRY_WINDOW_MS).toISOString())
    .order("created_at", { ascending: true })
    .limit(RETRY_BATCH);
  if (error) throw new Error(error.message);

  for (const row of (data ?? []) as OutboxRow[]) {
    summary.retried += 1;
    if (await deliver(admin, row)) summary.sent += 1;
    else summary.failed += 1;
  }
  return summary;
}
