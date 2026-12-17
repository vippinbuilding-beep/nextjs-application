import type { JobPay, JobPayUnit } from "@vippin/core/models/job-post";

import { toCents } from "../text";

/** Faixa com um lado só vira valor único; sem nenhum lado, sem pagamento. */
export function payRange(
  min: unknown,
  max: unknown,
  currency: string | null | undefined,
  unit: JobPayUnit | null,
): JobPay | null {
  const minCents = toCents(min);
  const maxCents = toCents(max);
  const code = currency?.trim().toUpperCase();
  if (!code || !/^[A-Z]{3}$/.test(code)) return null;
  const low = minCents ?? maxCents;
  const high = maxCents ?? minCents;
  if (low == null || high == null || high === 0) return null;
  return { minCents: Math.min(low, high), maxCents: Math.max(low, high), currency: code, unit };
}
