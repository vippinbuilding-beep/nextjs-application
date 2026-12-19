import "server-only";

/**
 * Envio pela API HTTP da Resend (sem SDK: um POST só, nada a instalar).
 *
 *   RESEND_API_KEY   chave com permissão "Sending access" (Resend → API Keys)
 *   EMAIL_FROM       remetente de um domínio verificado na Resend,
 *                    ex.: "Vippin <nao-responda@vippin.com.br>"
 *   EMAIL_REPLY_TO   opcional; cai para NEXT_PUBLIC_CONTACT_EMAIL
 *
 * Sem RESEND_API_KEY ou EMAIL_FROM o envio fica desligado (dev local): as
 * notificações in-app continuam funcionando normalmente.
 *
 * Nunca lança: quem chama decide se tenta de novo pelo `retryable`.
 */

const RESEND_URL = "https://api.resend.com/emails";
const TIMEOUT_MS = 8_000;

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Mesmo key + mesmo corpo em 24h = a Resend não manda de novo. */
  idempotencyKey: string;
  /** Cabeçalhos extras do e-mail (ex.: `List-Unsubscribe`). */
  headers?: Record<string, string>;
}

export type SendEmailResult =
  | { ok: true; id: string }
  | { ok: false; error: string; retryable: boolean };

export function isEmailEnabled(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    return { ok: false, error: "E-mail desligado (RESEND_API_KEY/EMAIL_FROM ausentes).", retryable: false };
  }

  const replyTo = process.env.EMAIL_REPLY_TO || process.env.NEXT_PUBLIC_CONTACT_EMAIL || undefined;

  try {
    const response = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey.slice(0, 256),
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...(replyTo ? { reply_to: replyTo } : {}),
        ...(input.headers && Object.keys(input.headers).length ? { headers: input.headers } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const payload = (await response.json().catch(() => null)) as
      | { id?: string; message?: string; name?: string }
      | null;

    if (response.ok && payload?.id) {
      return { ok: true, id: payload.id };
    }

    const message = payload?.message ?? `HTTP ${response.status}`;
    // 429 (limite) e 5xx passam; 4xx é erro de dados/chave/domínio e repetir
    // não resolve. 409 = idempotency key reaproveitada com outro corpo.
    const retryable = response.status === 429 || response.status >= 500;
    return { ok: false, error: `Resend ${response.status}: ${message}`.slice(0, 500), retryable };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Resend indisponível: ${message}`.slice(0, 500), retryable: true };
  }
}
