"use client";

import { Search, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { UserAvatar } from "@/components/ui/user-avatar";
import { memberDirectoryNextOffset } from "@vippin/core/domain/community";
import type { CommunityPerson } from "@vippin/core/models/community";
import { communityRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { Input } from "@vippin/ui/input";
import { Loading } from "@vippin/ui/loading";

const SEARCH_DELAY_MS = 300;

/**
 * "Membros" tab of the member area: who is in the area (owner first), with
 * search and "Ver mais". Only public profile data; management stays in the panel.
 */
export function MemberDirectory() {
  const { areaId, areaName, isOwner } = useCommunity();
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<CommunityPerson[] | null>(null);
  // Search the loaded list belongs to: "Ver mais" waits for a new search's first page.
  const [listQuery, setListQuery] = useState("");
  // Area total from the unfiltered list: searching does not change the header.
  const [areaTotal, setAreaTotal] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  // First page again whenever the search changes (with a small delay while typing).
  useEffect(() => {
    const id = ++requestId.current;
    const timer = setTimeout(
      () => {
        communityRepository
          .listMembers(areaId, 0, query)
          .then((page) => {
            if (id !== requestId.current) return;
            setPeople(page.people);
            setListQuery(query);
            if (!query.trim()) setAreaTotal(page.total);
            setHasMore(page.hasMore);
            setError(null);
          })
          .catch((err: unknown) => {
            if (id !== requestId.current) return;
            setError(err instanceof Error ? err.message : "Não foi possível carregar os membros.");
          });
      },
      query ? SEARCH_DELAY_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [areaId, query]);

  const nextOffset = memberDirectoryNextOffset(
    people ? { query: listQuery, people } : null,
    query,
  );

  const loadMore = useCallback(async () => {
    if (nextOffset === null) return;
    const id = requestId.current;
    const offset = nextOffset;
    setLoadingMore(true);
    try {
      const page = await communityRepository.listMembers(areaId, offset, query);
      if (id !== requestId.current) return;
      setPeople((current) => {
        const known = new Set((current ?? []).map((person) => person.id));
        return [...(current ?? []), ...page.people.filter((person) => !known.has(person.id))];
      });
      setHasMore(page.hasMore);
    } catch (err) {
      if (id === requestId.current) {
        setError(err instanceof Error ? err.message : "Não foi possível carregar os membros.");
      }
    } finally {
      setLoadingMore(false);
    }
  }, [areaId, nextOffset, query]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-[-0.025em] sm:text-4xl">Membros</h1>
          <p className="text-muted-foreground text-base sm:text-lg">
            {areaTotal === null
              ? `Quem participa de ${areaName}.`
              : areaTotal === 1
                ? `1 membro em ${areaName}.`
                : `${areaTotal.toLocaleString("pt-BR")} membros em ${areaName}.`}
          </p>
        </div>
        {isOwner && (
          <Button asChild variant="outline" className="shrink-0">
            <Link href="/painel/membros">Gerenciar membros</Link>
          </Button>
        )}
      </header>

      <div className="relative max-w-md">
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2"
          aria-hidden
        />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar por nome ou @"
          aria-label="Buscar membros"
          className="h-11 rounded-full pl-10"
        />
      </div>

      {error ? (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      ) : people === null ? (
        <Loading className="text-muted-foreground size-6" />
      ) : people.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <span className="bg-card flex size-12 items-center justify-center rounded-2xl">
            <Users className="size-5" aria-hidden />
          </span>
          <p className="text-muted-foreground text-lg">
            {query.trim() ? "Ninguém com esse nome por aqui." : "Ainda não tem membros na área."}
          </p>
        </div>
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {people.map((person) => (
              <li key={person.id}>
                <PersonCard person={person} />
              </li>
            ))}
          </ul>
          {hasMore && (
            <Button
              variant="outline"
              className="w-fit self-center"
              onClick={loadMore}
              disabled={loadingMore || nextOffset === null}
            >
              {loadingMore ? <Loading className="size-4" /> : "Ver mais"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function PersonCard({ person }: { person: CommunityPerson }) {
  const content = (
    <>
      <UserAvatar
        userId={person.id}
        name={person.name}
        avatarPath={person.avatarPath}
        avatarUrl={person.avatarUrl}
        size="lg"
      />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-semibold">{person.name}</span>
          {person.isOwner && (
            <span className="bg-secondary text-secondary-foreground shrink-0 rounded-full px-2 py-0.5 text-xs font-medium">
              Criador
            </span>
          )}
        </span>
        {person.slug && (
          <span className="text-muted-foreground truncate text-sm">@{person.slug}</span>
        )}
      </span>
    </>
  );

  const className =
    "bg-card flex min-h-20 items-center gap-4 rounded-2xl p-4 outline-none focus-visible:ring-4 focus-visible:ring-ring/30";

  // Consumers have no public page (no slug): the card is not a link.
  return person.slug ? (
    <Link href={`/@${person.slug}`} className={`${className} interactive-lift`}>
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}
