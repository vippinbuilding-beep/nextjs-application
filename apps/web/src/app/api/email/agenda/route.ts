import { NextResponse, type NextRequest } from "next/server";

import { AGENDA_UNSUBSCRIBE_PATH, verifyAgendaUnsubscribe } from "@/lib/email/agenda-unsubscribe";
import { setAgendaEmails } from "@/lib/email/agenda-preference";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Liga/desliga os e-mails da agenda de uma área, sem login (token do e-mail).
 *
 * - Descadastro em um clique do Gmail/Yahoo (`List-Unsubscribe-Post`): POST com
 *   u/a/t na URL e corpo `List-Unsubscribe=One-Click`. Responde 200.
 * - Formulário da página /email/agenda: POST com u/a/t e `enabled` no corpo.
 *   Volta para a página (303).
 *
 * Só POST: GET mudando estado seria disparado por antivírus que abrem links.
 */
export async function POST(request: NextRequest) {
  const url = request.nextUrl;
  const form = await request.formData().catch(() => null);
  const field = (name: string) => {
    const value = form?.get(name);
    return typeof value === "string" ? value : (url.searchParams.get(name) ?? undefined);
  };

  const verified = verifyAgendaUnsubscribe({ u: field("u"), a: field("a"), t: field("t") });
  if (!verified) return NextResponse.json({ error: "Link inválido." }, { status: 400 });

  const oneClick = form?.get("List-Unsubscribe") === "One-Click";
  const enabled = !oneClick && field("enabled") === "1";
  const ok = await setAgendaEmails(verified.userId, verified.areaId, enabled);

  if (oneClick) {
    return ok ? new NextResponse(null, { status: 200 }) : NextResponse.json({ error: "Falhou." }, { status: 500 });
  }

  const back = new URL(AGENDA_UNSUBSCRIBE_PATH, url.origin);
  for (const key of ["u", "a", "t"] as const) back.searchParams.set(key, field(key)!);
  back.searchParams.set("status", ok ? (enabled ? "on" : "off") : "error");
  return NextResponse.redirect(back, 303);
}
