"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { adminUserRepository } from "@vippin/supabase/factories/admin-repository-factory";

import { addAdminEmail, isAdminEmail } from "@/lib/admin/allowlist";
import { getCreatorJobsBoard, setJobsBoardEnabled } from "@/lib/admin/member-area-pages";

/**
 * Adiciona o usuário à allowlist `admin_users` (concede acesso ao painel).
 * Ação sensível: qualquer admin autenticado pode chamar (já passou pelo gate
 * do middleware), mas registramos quem fez via `created_by`.
 */
export async function makeUserAdmin(userId: string): Promise<void> {
  const user = await adminUserRepository.getDetail(userId);
  if (!user?.email) {
    throw new Error("Usuário sem e-mail cadastrado — não é possível torná-lo admin.");
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user: actor },
  } = await supabase.auth.getUser();

  await addAdminEmail(user.email, actor?.email ?? null);

  revalidatePath(`/usuarios/${userId}`);
}

/**
 * Liga ou desliga a página "Vagas de edição de vídeo" na área do criador.
 * Confere o admin de novo aqui (a action é um POST que qualquer um pode
 * mandar) e grava quem ligou em `enabled_by`.
 */
export async function setCreatorJobsBoard(userId: string, enabled: boolean): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user: actor },
  } = await supabase.auth.getUser();
  if (!actor || !(await isAdminEmail(actor.email))) {
    throw new Error("Só admin pode mudar as páginas da área.");
  }

  const board = await getCreatorJobsBoard(userId);
  if (!board) throw new Error("Este criador não tem área de membros.");

  await setJobsBoardEnabled(board.areaId, enabled, actor.id);
  revalidatePath(`/usuarios/${userId}`);
}
