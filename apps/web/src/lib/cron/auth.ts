import type { NextRequest } from "next/server";

/**
 * Confere o secret de um cron (`Authorization: Bearer ...` ou `?secret=`).
 * Padrão: `CRON_SECRET` (crons da Vercel). Rotas com secret próprio passam o
 * delas, ex.: a área de membros usa `MEMBER_AREA_CRON_SECRET`.
 */
export function isCronAuthorized(
  request: NextRequest,
  secret: string | undefined = process.env.CRON_SECRET
): boolean {
  if (!secret) return false;

  const authHeader = request.headers.get("authorization");
  if (authHeader === `Bearer ${secret}`) return true;

  return request.nextUrl.searchParams.get("secret") === secret;
}
