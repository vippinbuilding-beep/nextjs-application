import { timingSafeEqual } from "node:crypto";

import type { JobSource } from "@vippin/core/models/job-post";
import { JOB_SOURCE_IDS } from "@vippin/core/domain/job-board";

/** `JOBS_SOURCES=ytjobs,linkedin,...`; vazio liga todas. Nomes desconhecidos são ignorados. */
export function enabledJobSources(value: string | undefined): JobSource[] {
  if (!value?.trim()) return [...JOB_SOURCE_IDS];
  const wanted = new Set(value.split(",").map((s) => s.trim().toLowerCase()));
  return JOB_SOURCE_IDS.filter((source) => wanted.has(source));
}

/**
 * Ordem das fontes grátis na coleta: a Himalayas é uma listagem rápida e vai
 * antes do YT Jobs, que lê o detalhe de cada vaga até o fim do prazo.
 */
export function freeSourceOrder(sources: readonly JobSource[]): JobSource[] {
  const rank = (source: JobSource) => (source === "himalayas" ? 0 : 1);
  return [...sources].sort((a, b) => rank(a) - rank(b));
}

/** Compara o segredo do webhook em tempo constante; sem segredo configurado, nada passa. */
export function isApifyWebhookAuthorized(given: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

type WebhookEnv = {
  NEXT_PUBLIC_SITE_URL?: string;
  /** Endereço fixo da branch na Vercel (ex.: a develop), sem `https://`. */
  VERCEL_BRANCH_URL?: string;
  /** "Protection Bypass for Automation": deixa o Apify passar pela proteção do preview. */
  VERCEL_AUTOMATION_BYPASS_SECRET?: string;
};

/**
 * O Apify chama esta URL quando cada execução termina. Em produção volta pelo
 * site; no preview (sem `NEXT_PUBLIC_SITE_URL`), pelo endereço fixo da branch,
 * com o bypass da proteção da Vercel quando ele existe. Sem nenhum dos dois,
 * `null`: não há para onde voltar.
 */
export function apifyWebhookUrl(env: WebhookEnv, secret: string): string | null {
  const base =
    env.NEXT_PUBLIC_SITE_URL?.trim() || (env.VERCEL_BRANCH_URL?.trim() ? `https://${env.VERCEL_BRANCH_URL.trim()}` : "");
  if (!base) return null;
  const params = [`secret=${encodeURIComponent(secret)}`];
  const bypass = env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
  if (bypass) params.push(`x-vercel-protection-bypass=${encodeURIComponent(bypass)}`);
  return `${base.replace(/\/+$/, "")}/api/webhooks/apify?${params.join("&")}`;
}

/** A URL do webhook com as variáveis do deploy (`null`: Apify sem segredo ou sem endereço). */
export function apifyWebhookUrlFromEnv(): string | null {
  const secret = process.env.APIFY_WEBHOOK_SECRET;
  if (!secret) return null;
  return apifyWebhookUrl(
    {
      NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
      VERCEL_BRANCH_URL: process.env.VERCEL_BRANCH_URL,
      VERCEL_AUTOMATION_BYPASS_SECRET: process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
    },
    secret,
  );
}
