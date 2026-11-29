import type { User } from "@vippin/core/models/user";

/** Onde o criador preenche nome legal, nascimento e PIX. */
export const PAYOUT_DETAILS_HREF = "/profile/edit#receber";

/**
 * Nome legal, nascimento e PIX: opcionais no cadastro, exigidos para vender
 * (publicar produto, ligar o "Me pergunte") e sacar. O banco é a garantia; isto
 * só antecipa o aviso na tela.
 */
export function hasPayoutDetails(
  user: Pick<User, "name" | "birthDate" | "pixKey"> | null | undefined
): boolean {
  return Boolean(user?.name?.trim() && user.birthDate && user.pixKey?.trim());
}
