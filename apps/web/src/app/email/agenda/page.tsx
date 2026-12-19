import type { Metadata } from "next";

import { Button } from "@vippin/ui/button";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { PageShell } from "@vippin/ui/page-shell";
import { SiteLogo } from "@/components/ui/site-logo";
import { readAgendaEmails } from "@/lib/email/agenda-preference";
import { AGENDA_UNSUBSCRIBE_API_PATH, verifyAgendaUnsubscribe } from "@/lib/email/agenda-unsubscribe";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "E-mails da agenda | Vippin",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * Página do link "parar de receber e-mails da agenda" do rodapé. Abrir o link
 * não muda nada (antivírus abrem links sozinhos): a pessoa confirma no botão.
 */
export default async function AgendaEmailsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const token = { u: one(params.u), a: one(params.a), t: one(params.t) };
  const status = one(params.status);
  const verified = verifyAgendaUnsubscribe(token);
  const state = verified ? await readAgendaEmails(verified.userId, verified.areaId) : null;

  let title: string;
  let description: string;
  let action: { enabled: "0" | "1"; label: string; variant: "default" | "outline" } | null = null;

  if (!verified || !state) {
    title = "Link inválido";
    description = "Este link não funciona mais. Abra o e-mail mais recente da agenda e tente de novo.";
  } else if (status === "error") {
    title = "Não deu certo";
    description = "Tente de novo em alguns minutos.";
    action = state.enabled
      ? { enabled: "0", label: "Parar de receber", variant: "default" }
      : { enabled: "1", label: "Voltar a receber", variant: "outline" };
  } else if (!state.enabled) {
    title = status === "off" ? "Pronto, e-mails desligados" : "E-mails da agenda desligados";
    description = `Você não recebe mais e-mails sobre os eventos e vídeos de ${state.areaName}. Os avisos continuam no app.`;
    action = { enabled: "1", label: "Voltar a receber", variant: "outline" };
  } else {
    title = status === "on" ? "Pronto, e-mails ligados" : `Parar de receber e-mails da agenda de ${state.areaName}?`;
    description =
      status === "on"
        ? `Você volta a receber e-mails sobre eventos novos, mudanças de horário e vídeos de ${state.areaName}.`
        : "Você deixa de receber e-mails sobre eventos novos, mudanças de horário, lembretes e vídeos desta área. Os avisos continuam no app.";
    action = status === "on" ? null : { enabled: "0", label: "Parar de receber", variant: "default" };
  }

  return (
    <LayoutBackground element="main" className="flex min-h-svh flex-col">
      <PageShell width="narrow" className="flex-1 justify-center">
        <div className="flex flex-col items-start gap-6">
          <SiteLogo size={40} nameClassName="text-xl" className="w-auto" />
          <div className="flex flex-col gap-3">
            <h1 className="text-4xl font-semibold tracking-[-0.03em]">{title}</h1>
            <p className="text-muted-foreground text-lg">{description}</p>
          </div>
          {action && verified && (
            <form method="post" action={AGENDA_UNSUBSCRIBE_API_PATH}>
              <input type="hidden" name="u" value={token.u} />
              <input type="hidden" name="a" value={token.a} />
              <input type="hidden" name="t" value={token.t} />
              <input type="hidden" name="enabled" value={action.enabled} />
              <Button type="submit" size="lg" variant={action.variant}>
                {action.label}
              </Button>
            </form>
          )}
        </div>
      </PageShell>
    </LayoutBackground>
  );
}
