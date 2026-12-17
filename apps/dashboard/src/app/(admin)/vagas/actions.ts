"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseServerClient } from "@vippin/supabase/client/server";

import { isAdminEmail } from "@/lib/admin/allowlist";

export interface JobBoardActionState {
  ok?: boolean;
  message?: string;
  error?: string;
}

/**
 * "Rodar coleta agora", "Triar pendentes" e "Retriar com o prompt atual".
 * A regra fica no apps/web (`/api/admin/job-board`); aqui só confere o admin
 * e repassa com o segredo compartilhado, como os envios.
 */
export async function runJobBoardAction(
  _prev: JobBoardActionState,
  formData: FormData
): Promise<JobBoardActionState> {
  const webUrl = process.env.WEB_APP_URL?.replace(/\/$/, "");
  const secret = process.env.ADMIN_API_SECRET;
  if (!webUrl || !secret) {
    return { error: "Configure WEB_APP_URL e ADMIN_API_SECRET no dashboard." };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isAdminEmail(user.email))) return { error: "Só admin." };

  const action = String(formData.get("action") ?? "");
  const source = String(formData.get("source") ?? "") || undefined;
  try {
    const res = await fetch(`${webUrl}/api/admin/job-board`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ action, source }),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (!res.ok) return { error: body.error ?? `Falha (${res.status}).` };
    revalidatePath("/vagas");
    return { ok: true, message: body.message ?? "Pronto." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha de rede." };
  }
}
