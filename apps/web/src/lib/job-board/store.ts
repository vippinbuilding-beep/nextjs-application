import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { JobSource, RawJob } from "@vippin/core/models/job-post";

import { planMerge } from "./merge";

/** Lotes para `in (...)` e inserts, longe do limite de URL do PostgREST. */
const CHUNK = 200;

function chunks<T>(list: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function existingIds(db: SupabaseClient, ids: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const part of chunks([...new Set(ids)])) {
    const { data, error } = await db.from("job_posts").select("id").in("id", part);
    if (error) throw new Error(`job_posts (ids): ${error.message}`);
    for (const row of data ?? []) found.add(row.id as string);
  }
  return found;
}

/** Ids das vagas que já estão no banco (para o YT Jobs buscar o detalhe só das novas). */
export async function knownJobIds(db: SupabaseClient, ids: string[]): Promise<Set<string>> {
  return existingIds(db, ids);
}

/**
 * Grava a coleta: vaga nova entra inteira; a que já existe só ganha
 * `last_seen`/`is_open`. Devolve quantas eram novas.
 */
export async function mergeJobs(
  db: SupabaseClient,
  args: { jobs: readonly RawJob[]; seenIds?: readonly string[]; now: Date },
): Promise<{ newJobs: number }> {
  const ids = [...args.jobs.map((j) => j.id), ...(args.seenIds ?? [])];
  const plan = planMerge({ ...args, existingIds: await existingIds(db, ids) });
  const nowIso = args.now.toISOString();

  for (const part of chunks(plan.inserts)) {
    // `ignoreDuplicates`: dois webhooks ao mesmo tempo não sobrescrevem a triagem.
    const { error } = await db.from("job_posts").upsert(part, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error(`job_posts (insert): ${error.message}`);
  }
  for (const [list, isOpen] of [
    [plan.openIds, true],
    [plan.closedIds, false],
  ] as const) {
    for (const part of chunks(list)) {
      const { error } = await db
        .from("job_posts")
        .update({ last_seen: nowIso, is_open: isOpen })
        .in("id", part);
      if (error) throw new Error(`job_posts (touch): ${error.message}`);
    }
  }
  return { newJobs: plan.inserts.length };
}

/** Listagem completa bem-sucedida: fecha as vagas da fonte que não apareceram. */
export async function closeMissingListing(db: SupabaseClient, source: JobSource, runStartedAt: Date): Promise<void> {
  const { error } = await db
    .from("job_posts")
    .update({ is_open: false })
    .eq("source", source)
    .eq("is_open", true)
    .lt("last_seen", runStartedAt.toISOString());
  if (error) throw new Error(`job_posts (fechar listagem): ${error.message}`);
}

/** Fontes por janela: fecha o que passou do prazo. */
export async function closeExpiredWindows(db: SupabaseClient, now: Date): Promise<void> {
  const { error } = await db
    .from("job_posts")
    .update({ is_open: false })
    .eq("is_open", true)
    .not("closes_at", "is", null)
    .lt("closes_at", now.toISOString());
  if (error) throw new Error(`job_posts (fechar prazo): ${error.message}`);
}

/** Atualiza a linha de status da página (contagem de visíveis abertas por fonte). */
export async function refreshBoardStatus(db: SupabaseClient, now: Date, checked?: number): Promise<void> {
  const { data, error } = await db.from("job_posts").select("source").eq("visible", true).eq("is_open", true).limit(10000);
  if (error) throw new Error(`job_posts (contagem): ${error.message}`);
  const counts: Record<string, number> = {};
  for (const row of data ?? []) counts[row.source as string] = (counts[row.source as string] ?? 0) + 1;
  const patch: Record<string, unknown> = { id: 1, updated_at: now.toISOString(), counts };
  if (checked != null) patch.checked = checked;
  const { error: upsertError } = await db.from("job_board_status").upsert(patch, { onConflict: "id" });
  if (upsertError) throw new Error(`job_board_status: ${upsertError.message}`);
}
