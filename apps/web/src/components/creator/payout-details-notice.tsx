import { Wallet } from "lucide-react";
import Link from "next/link";

import { Button } from "@vippin/ui/button";
import { PAYOUT_DETAILS_HREF } from "@/lib/profile/payout-details";

/**
 * Aviso de que faltam os dados para receber. Usado onde o criador começa a
 * vender (novo produto, Me pergunte) e no saque.
 */
export function PayoutDetailsNotice({ action }: { action: string }) {
  return (
    <div className="bg-muted/60 flex flex-col gap-3 rounded-2xl border border-dashed border-border p-4 sm:flex-row sm:items-center">
      <span className="bg-primary text-primary-foreground flex size-10 shrink-0 items-center justify-center rounded-xl">
        <Wallet className="size-5" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm font-semibold">Complete seus dados para receber</p>
        <p className="text-muted-foreground text-xs">
          Para {action}, precisamos do seu nome completo, data de nascimento e chave PIX.
          Leva um minuto.
        </p>
      </div>
      <Button asChild size="sm" variant="outline" className="shrink-0">
        <Link href={PAYOUT_DETAILS_HREF}>Preencher</Link>
      </Button>
    </div>
  );
}
