import { Check, ChevronRight } from "lucide-react";
import Link from "next/link";

import type { User } from "@vippin/core/models/user";
import { Card, CardContent } from "@vippin/ui/card";
import { cn } from "@vippin/ui/lib/utils";
import { hasPayoutDetails, PAYOUT_DETAILS_HREF } from "@/lib/profile/payout-details";

interface ChecklistItem {
  id: string;
  title: string;
  description: string;
  href: string;
  done: boolean;
}

interface ProfileChecklistProps {
  user: User;
  productCount: number;
  linkCount: number;
}

/** O que falta no perfil do criador, na ordem em que faz sentido completar. */
export function buildProfileChecklist({
  user,
  productCount,
  linkCount,
}: ProfileChecklistProps): ChecklistItem[] {
  const hasSocials = Object.values(user.socials ?? {}).some((value) => value?.trim());

  return [
    {
      id: "avatar",
      title: "Foto de perfil",
      description: "Ajuda sua audiência a reconhecer você.",
      href: "/profile/edit",
      done: Boolean(user.avatarPath || user.avatarUrl),
    },
    {
      id: "bio",
      title: "Bio",
      description: "Uma frase sobre você no topo da sua página.",
      href: "/profile/edit",
      done: Boolean(user.bio?.trim()),
    },
    {
      id: "links",
      title: "Redes sociais ou links",
      description: "Leve quem visita sua página até onde você já está.",
      href: hasSocials || linkCount > 0 ? "/profile/links" : "/profile/edit",
      done: hasSocials || linkCount > 0,
    },
    {
      id: "payout",
      title: "Dados para receber",
      description: "Nome completo, data de nascimento e chave PIX. Necessários para vender.",
      href: PAYOUT_DETAILS_HREF,
      done: hasPayoutDetails(user),
    },
    {
      id: "sell",
      title: "Comece a vender",
      description: "Publique um produto ou ative o Me pergunte.",
      href: productCount > 0 || user.askMeEnabled ? "/painel/produtos" : "/products/new",
      done: productCount > 0 || Boolean(user.askMeEnabled),
    },
  ];
}

/**
 * Checklist "Complete seu perfil" do painel: o onboarding só pede o nome
 * público, e o resto o criador completa aqui, no seu tempo. Some quando tudo
 * está feito.
 */
export function ProfileChecklist(props: ProfileChecklistProps) {
  const items = buildProfileChecklist(props);
  const doneCount = items.filter((item) => item.done).length;
  if (doneCount === items.length) return null;

  const progress = Math.round((doneCount / items.length) * 100);

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-lg font-semibold">Complete seu perfil</h2>
            <span className="text-muted-foreground text-sm font-medium tabular-nums">
              {doneCount} de {items.length}
            </span>
          </div>
          <div
            className="bg-muted h-2 overflow-hidden rounded-full"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={items.length}
            aria-valuenow={doneCount}
            aria-label="Perfil completo"
          >
            <div
              className="bg-primary h-full rounded-full transition-[width] duration-500 ease-spring-soft"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        <ul className="-mx-3 flex flex-col">
          {items.map((item) => (
            <li key={item.id}>
              {item.done ? (
                <div className="flex items-center gap-3 px-3 py-2.5">
                  <span className="bg-success/15 text-success flex size-7 shrink-0 items-center justify-center rounded-full">
                    <Check className="size-4" aria-hidden />
                  </span>
                  <span className="text-muted-foreground text-sm line-through decoration-1">
                    {item.title}
                  </span>
                  <span className="sr-only">(feito)</span>
                </div>
              ) : (
                <Link
                  href={item.href}
                  className="group flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors hover:bg-accent"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-7 shrink-0 rounded-full border-2 border-dashed",
                      item.id === "payout" ? "border-primary" : "border-border"
                    )}
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm font-semibold leading-tight">{item.title}</span>
                    <span className="text-muted-foreground text-xs leading-snug">
                      {item.description}
                    </span>
                  </span>
                  <ChevronRight className="text-muted-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
                </Link>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
