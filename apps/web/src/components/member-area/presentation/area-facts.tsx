import { Lock, Tag } from "lucide-react";
import Link from "next/link";

import { UserAvatar } from "@/components/ui/user-avatar";
import { formatBRL } from "@vippin/core/domain/money";

interface AreaFactsProps {
  lowestMonthlyCents: number | null;
  creatorId: string;
  creatorName: string;
  creatorSlug: string;
  creatorAvatarPath?: string | null;
  creatorAvatarUrl?: string | null;
}

/**
 * Linha de fatos da área de membros: acesso privado, preço inicial e criador.
 * Itens separados com ícone, sem separador "·" nem caixa alta.
 */
export function AreaFacts({
  lowestMonthlyCents,
  creatorId,
  creatorName,
  creatorSlug,
  creatorAvatarPath,
  creatorAvatarUrl,
}: AreaFactsProps) {
  return (
    <ul
      aria-label="Informações da área"
      className="text-muted-foreground flex flex-wrap items-center gap-x-5 gap-y-2.5 text-sm"
    >
      <li className="flex items-center gap-2">
        <Lock className="size-4 shrink-0" aria-hidden />
        <span>Privada</span>
      </li>

      {lowestMonthlyCents !== null && (
        <li className="flex items-center gap-2">
          <Tag className="size-4 shrink-0" aria-hidden />
          <span>a partir de {formatBRL(lowestMonthlyCents)}/mês</span>
        </li>
      )}

      <li>
        <Link
          href={`/@${creatorSlug}`}
          className="hover:text-foreground inline-flex items-center gap-2 rounded-full outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30"
        >
          <UserAvatar
            userId={creatorId}
            name={creatorName}
            avatarPath={creatorAvatarPath}
            avatarUrl={creatorAvatarUrl}
            size="xs"
          />
          <span>Por {creatorName}</span>
        </Link>
      </li>
    </ul>
  );
}
