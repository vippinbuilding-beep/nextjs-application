import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { AbacatePayApiError } from "@vippin/supabase/infrastructure/abacatepay/abacatepay-client";

/**
 * Um saque por criador por vez (`creator_payout_locks`). Sem isso, dois
 * saques simultâneos leem o mesmo saldo e mandam dois Pix. A reserva vale
 * até a função terminar; uma reserva mais velha que `STALE_MS` (a função
 * caiu antes de mandar o Pix) pode ser retomada.
 *
 * Antes de mandar o Pix, a intenção fica gravada na reserva
 * (`stuck_transfer_id = 'sending:<externalId>'`) e só é limpa quando o
 * resultado foi registrado. Se a função morrer no meio (a Vercel mata por
 * tempo), a reserva fica presa: nunca é liberada nem retomada sozinha, e a
 * equipe confere pelo `externalId` se o Pix saiu.
 */
const STALE_MS = 10 * 60 * 1000;

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

export interface PayoutLock {
  creatorId: string;
  /** Grava a intenção antes do Pix. Se não conseguir, lança: não mande o Pix. */
  beginPix(externalId: string): Promise<void>;
  /** O resultado do Pix foi registrado: a reserva pode ser liberada no fim. */
  settle(): Promise<void>;
}

export type PayoutLockResult<T> =
  | { status: "done"; value: T }
  /** Outro saque do criador está em curso agora. */
  | { status: "busy" }
  /** Um saque anterior ficou sem resultado registrado: a equipe precisa conferir. */
  | { status: "stuck" };

/** Roda `fn` com a reserva do criador. */
export async function withCreatorPayoutLock<T>(
  creatorId: string,
  fn: (lock: PayoutLock) => Promise<T>
): Promise<PayoutLockResult<T>> {
  const admin = createSupabaseAdminClient();
  const acquired = await tryAcquire(admin, creatorId);
  if (acquired === "busy" || acquired === "stuck") return { status: acquired };

  const lock: PayoutLock = {
    creatorId,
    async beginPix(externalId) {
      const { data, error } = await admin
        .from("creator_payout_locks")
        .update({ stuck_transfer_id: `sending:${externalId}` })
        .eq("creator_id", creatorId)
        .eq("locked_at", acquired)
        .select("creator_id");
      if (error || (data ?? []).length === 0) {
        throw new Error("Não foi possível reservar o saque. Tente de novo em instantes.");
      }
    },
    async settle() {
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const { error } = await admin
          .from("creator_payout_locks")
          .update({ stuck_transfer_id: null })
          .eq("creator_id", creatorId)
          .eq("locked_at", acquired)
          .like("stuck_transfer_id", "sending:%");
        if (!error) return;
        await new Promise((resolve) => setTimeout(resolve, attempt * 500));
      }
      // Fica presa: seguro (nenhum saque novo), a equipe libera à mão.
      console.error("[repasse] ALERTA: saque registrado, mas a reserva não foi liberada; apagar à mão:", { creatorId });
    },
  };

  try {
    return { status: "done", value: await fn(lock) };
  } finally {
    const { error } = await admin
      .from("creator_payout_locks")
      .delete()
      .eq("creator_id", creatorId)
      .eq("locked_at", acquired)
      .is("stuck_transfer_id", null);
    if (error) console.error("[repasse] não liberou a reserva do saque:", error.message);
  }
}

/** O `locked_at` da reserva obtida, ou por que não obteve. */
async function tryAcquire(admin: AdminClient, creatorId: string): Promise<string | "busy" | "stuck"> {
  const { data, error } = await admin
    .from("creator_payout_locks")
    .insert({ creator_id: creatorId })
    .select("locked_at")
    .single();
  if (!error) return data.locked_at as string;
  if (error.code !== "23505") throw new Error(error.message);

  // Já reservado: só retoma uma reserva vencida e sem Pix pendente, de forma
  // atômica (o update condicionado ao `locked_at` velho só passa para um).
  const staleBefore = new Date(Date.now() - STALE_MS).toISOString();
  const { data: taken, error: takeError } = await admin
    .from("creator_payout_locks")
    .update({ locked_at: new Date().toISOString() })
    .eq("creator_id", creatorId)
    .lt("locked_at", staleBefore)
    .is("stuck_transfer_id", null)
    .select("locked_at");
  if (takeError) throw new Error(takeError.message);
  const lockedAt = taken?.[0]?.locked_at as string | undefined;
  if (lockedAt) return lockedAt;

  const { data: current, error: readError } = await admin
    .from("creator_payout_locks")
    .select("stuck_transfer_id, locked_at")
    .eq("creator_id", creatorId)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  const stuckId = current?.stuck_transfer_id as string | null | undefined;
  if (!stuckId) return "busy";
  // `sending:` recente é um Pix saindo agora (outro clique, outra aba): em
  // andamento. Só fica "em conferência" se a função morreu no meio (reserva
  // velha) ou se o resultado do Pix não foi claro (`unknown:`/transferência).
  const fresh = current?.locked_at && new Date(current.locked_at as string).getTime() >= Date.now() - STALE_MS;
  if (stuckId.startsWith("sending:") && fresh) return "busy";
  return "stuck";
}

/**
 * Grava que o Pix saiu. Depois de o dinheiro sair, uma falha aqui não pode
 * virar "repasse falhou" (o cron mandaria de novo): tenta algumas vezes e, se
 * o banco seguir falhando, a reserva fica presa com o id da transferência e
 * sai o ALERTA. Registrado, libera a reserva (`settle`).
 */
export async function recordPayoutSent(
  mark: () => Promise<void>,
  context: { creatorId: string; transferId: string },
  lock?: PayoutLock
): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await mark();
      await lock?.settle();
      return;
    } catch (error) {
      if (attempt === 3) {
        await holdPayoutLock(context);
        console.error(
          "[repasse] ALERTA: Pix enviado, mas não foi possível marcar os itens como repassados. Saques do criador travados até marcar à mão e apagar a linha em creator_payout_locks:",
          { ...context, error: error instanceof Error ? error.message : String(error) }
        );
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    }
  }
}

/**
 * Prende a reserva do criador: uma transferência saiu (ou pode ter saído) sem
 * ser registrada. Upsert: mesmo que a reserva tenha sido retomada e apagada
 * por outra execução no meio, a linha presa volta a existir.
 */
export async function holdPayoutLock(context: { creatorId: string; transferId: string }): Promise<void> {
  const admin = createSupabaseAdminClient();
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const { data, error } = await admin
      .from("creator_payout_locks")
      .upsert(
        { creator_id: context.creatorId, locked_at: new Date().toISOString(), stuck_transfer_id: context.transferId },
        { onConflict: "creator_id" }
      )
      .select("creator_id");
    if (!error && (data ?? []).length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, attempt * 500));
  }
  console.error("[repasse] ALERTA: não prendeu a reserva do saque; travar o criador à mão:", context);
}

/**
 * O Pix foi recusado com certeza (a AbacatePay respondeu um erro de
 * validação)? Erro de rede, tempo esgotado, 408/429 ou 5xx: não dá para saber
 * se a transferência saiu, então o repasse não pode ser marcado como falho
 * (o cron mandaria de novo).
 */
export function isClearPixRejection(error: unknown): boolean {
  return (
    error instanceof AbacatePayApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  );
}

/** Pix com resultado desconhecido: prende a reserva do criador e alerta. */
export async function holdAfterUnknownPix(
  context: { creatorId: string; externalId: string },
  error: unknown
): Promise<void> {
  await holdPayoutLock({ creatorId: context.creatorId, transferId: `unknown:${context.externalId}` });
  console.error(
    "[repasse] ALERTA: Pix sem resposta clara da AbacatePay; conferir pelo externalId se saiu. Saques do criador travados até resolver à mão:",
    { ...context, error: error instanceof Error ? error.message : String(error) }
  );
}
