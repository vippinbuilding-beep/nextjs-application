import { timingSafeEqual } from "node:crypto";

import type { JobSource } from "@vippin/core/models/job-post";
import { JOB_SOURCE_IDS } from "@vippin/core/domain/job-board";

/** `JOBS_SOURCES=ytjobs,linkedin,...`; vazio liga todas. Nomes desconhecidos são ignorados. */
export function enabledJobSources(value: string | undefined): JobSource[] {
  if (!value?.trim()) return [...JOB_SOURCE_IDS];
  const wanted = new Set(value.split(",").map((s) => s.trim().toLowerCase()));
  return JOB_SOURCE_IDS.filter((source) => wanted.has(source));
}

/** Compara o segredo do webhook em tempo constante; sem segredo configurado, nada passa. */
export function isApifyWebhookAuthorized(given: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** O Apify chama esta URL quando cada execução termina. */
export function apifyWebhookUrl(siteUrl: string, secret: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/api/webhooks/apify?secret=${encodeURIComponent(secret)}`;
}
