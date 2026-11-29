"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { MemberAreaCover } from "@/components/member-area/member-area-cover";
import { memberAreaPublicPath } from "@vippin/core/domain/member-area";
import type { MyMembership } from "@vippin/core/models/member-area";
import { memberAreaRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";

interface MyMembershipsListProps {
  userId: string;
}

/** Áreas de membros de que o usuário participa, em grade (capa + nome). */
export function MyMembershipsList({ userId }: MyMembershipsListProps) {
  const [items, setItems] = useState<MyMembership[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    memberAreaRepository
      .listMyMemberships(userId)
      .then((result) => {
        if (!cancelled) setItems(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Não foi possível carregar suas áreas.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (error) {
    return (
      <p className="text-destructive" role="alert">
        {error}
      </p>
    );
  }

  if (items === null) {
    return (
      <ul className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
        {[0, 1, 2].map((index) => (
          <li key={index} className="flex flex-col gap-3">
            <span className="bg-muted block aspect-video animate-pulse rounded-3xl" />
            <span className="bg-muted block h-5 w-2/3 animate-pulse rounded-full" />
          </li>
        ))}
      </ul>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p className="text-muted-foreground text-lg">
          Você ainda não participa de nenhuma área de membros.
        </p>
        <Button asChild variant="outline">
          <Link href="/explore">Explorar criadores</Link>
        </Button>
      </div>
    );
  }

  return (
    <ul className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => {
        const href = item.area.creatorSlug
          ? memberAreaPublicPath(item.area.creatorSlug)
          : null;
        const content = (
          <>
            <MemberAreaCover
              areaId={item.area.id}
              coverPath={item.area.coverPath}
              sizes="(min-width: 1024px) 360px, (min-width: 640px) 45vw, 100vw"
            />
            <span className="flex min-w-0 flex-col gap-1 px-1">
              <span className="truncate text-lg font-semibold">{item.area.name}</span>
              <span className="text-muted-foreground truncate">
                {item.area.creatorName}
              </span>
              <span className="text-muted-foreground text-sm">Plano {item.planName}</span>
            </span>
          </>
        );

        return (
          <li key={item.id}>
            {href ? (
              <Link
                href={href}
                className="interactive-lift flex flex-col gap-3 rounded-3xl outline-none focus-visible:ring-4 focus-visible:ring-ring/30"
              >
                {content}
              </Link>
            ) : (
              <div className="flex flex-col gap-3">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
