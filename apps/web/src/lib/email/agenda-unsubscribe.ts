import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Link "parar de receber e-mails da agenda desta área", sem login: o token é um
 * HMAC de `usuário:área`, então só quem recebeu o e-mail consegue usar. Não
 * expira (o link do rodapé de um e-mail antigo continua valendo), e o pior que
 * alguém faz com ele é ligar/desligar esses e-mails daquela pessoa naquela área.
 *
 *   EMAIL_LINK_SECRET  opcional; sem ele, usa o CRON_SECRET.
 */

export const AGENDA_UNSUBSCRIBE_PATH = "/email/agenda";
export const AGENDA_UNSUBSCRIBE_API_PATH = "/api/email/agenda";

function secret(): string | null {
  return process.env.EMAIL_LINK_SECRET || process.env.CRON_SECRET || null;
}

function sign(key: string, userId: string, areaId: string): string {
  return createHmac("sha256", key).update(`agenda-unsubscribe:${userId}:${areaId}`).digest("base64url");
}

export interface AgendaUnsubscribeParams {
  u: string;
  a: string;
  t: string;
}

export function agendaUnsubscribeParams(userId: string, areaId: string): AgendaUnsubscribeParams | null {
  const key = secret();
  return key ? { u: userId, a: areaId, t: sign(key, userId, areaId) } : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Devolve `{ userId, areaId }` se o token confere. */
export function verifyAgendaUnsubscribe(
  params: Partial<AgendaUnsubscribeParams>
): { userId: string; areaId: string } | null {
  const key = secret();
  const { u, a, t } = params;
  if (!key || !u || !a || !t || !UUID.test(u) || !UUID.test(a)) return null;
  const expected = Buffer.from(sign(key, u, a));
  const given = Buffer.from(t);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return { userId: u, areaId: a };
}
