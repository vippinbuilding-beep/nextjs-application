/**
 * Quantas assinaturas a área tem, a partir da resposta de
 * `GET /api/member-area/status`. `null` quando a contagem falhou: tirar a área
 * do ar cancela as assinaturas e não tem volta, então a falha nunca vira zero
 * (zero pula a confirmação).
 */
export function liveSubscriptionsFromResponse(ok: boolean, body: unknown): number | null {
  if (!ok || !body || typeof body !== "object") return null;
  const value = (body as { liveSubscriptions?: unknown }).liveSubscriptions;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}
