"use client";

import { BriefcaseBusiness } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { useNow } from "@/hooks/use-now";
import {
  EMPTY_JOB_FILTERS,
  JOB_BOARD_PAGE_SIZE,
  countByFacet,
  filterJobs,
  hasActiveJobFilters,
  sortJobs,
  type JobFilters,
  type JobSort,
} from "@vippin/core/domain/job-board";
import type { JobBoardStatus, JobPost } from "@vippin/core/models/job-post";
import { jobBoardRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";

import { JobCard } from "./job-card";
import { JobFiltersBar } from "./job-filters";

const TIME = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const DAY = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "America/Sao_Paulo" });
const DAY_KEY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });

function updatedLabel(updatedAt: string | null, now: Date): string | null {
  if (!updatedAt) return null;
  const date = new Date(updatedAt);
  if (Number.isNaN(date.getTime())) return null;
  const today = DAY_KEY.format(now) === DAY_KEY.format(date);
  return today ? `Atualizado hoje às ${TIME.format(date)}` : `Atualizado em ${DAY.format(date)}`;
}

/** Ocupa o lugar dos filtros e de quatro vagas enquanto carrega (sem pulo quando chegam). */
function JobBoardSkeleton() {
  return (
    <div className="flex flex-col gap-10" aria-busy="true" aria-label="Carregando vagas">
      <div className="flex flex-col gap-5">
        <span className="bg-card h-9 animate-pulse rounded-xl" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {[0, 1, 2, 3, 4].map((index) => (
            <span
              key={index}
              className={`bg-card h-9 animate-pulse rounded-xl${index === 4 ? " col-span-2 md:col-span-1" : ""}`}
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {[64, 88, 72, 96, 80].map((width) => (
            <span key={width} className="bg-card h-9 animate-pulse rounded-full" style={{ width }} />
          ))}
        </div>
      </div>
      <ul className="grid gap-4 md:grid-cols-2">
        {[0, 1, 2, 3].map((index) => (
          <li key={index} className="border-border flex h-64 flex-col gap-4 rounded-2xl border p-5">
            <div className="flex items-center gap-3">
              <span className="bg-card size-11 animate-pulse rounded-xl" />
              <div className="flex flex-1 flex-col gap-2">
                <span className="bg-card h-4 w-1/2 animate-pulse rounded-full" />
                <span className="bg-card h-3 w-1/3 animate-pulse rounded-full" />
              </div>
            </div>
            <span className="bg-card h-5 w-3/4 animate-pulse rounded-full" />
            <span className="bg-card h-4 w-full animate-pulse rounded-full" />
            <span className="bg-card h-4 w-5/6 animate-pulse rounded-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Página "Vagas": carrega as vagas abertas uma vez (a RLS só entrega a quem
 * participa) e filtra no navegador, como no SME.
 */
export function JobBoardView() {
  const { areaName } = useCommunity();
  const [jobs, setJobs] = useState<JobPost[] | null>(null);
  const [status, setStatus] = useState<JobBoardStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filters, setFilters] = useState<JobFilters>(EMPTY_JOB_FILTERS);
  const [sort, setSort] = useState<JobSort>("recent");
  const [shown, setShown] = useState(JOB_BOARD_PAGE_SIZE);
  const [firstNew, setFirstNew] = useState(JOB_BOARD_PAGE_SIZE);
  const now = useNow(60_000);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, board] = await Promise.all([
          jobBoardRepository.listOpenJobs(),
          jobBoardRepository.getStatus().catch(() => null),
        ]);
        if (cancelled) return;
        setJobs(list);
        setStatus(board);
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "Não foi possível carregar as vagas.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const counts = useMemo(() => countByFacet(jobs ?? [], now), [jobs, now]);
  // A busca filtra a cada tecla: com a lista adiada, o campo responde na hora
  // e a grade acompanha logo depois (sem travar a digitação em celular fraco).
  const deferredFilters = useDeferredValue(filters);
  const results = useMemo(
    () => sortJobs(filterJobs(jobs ?? [], deferredFilters, now), sort),
    [jobs, deferredFilters, sort, now]
  );
  const filtering = hasActiveJobFilters(filters);

  // Mudar um filtro volta para as primeiras vagas.
  const changeFilters = (next: JobFilters) => {
    setFilters(next);
    setShown(JOB_BOARD_PAGE_SIZE);
    setFirstNew(JOB_BOARD_PAGE_SIZE);
  };
  const changeSort = (next: JobSort) => {
    setSort(next);
    setShown(JOB_BOARD_PAGE_SIZE);
    setFirstNew(JOB_BOARD_PAGE_SIZE);
  };
  const showMore = () => {
    setFirstNew(shown);
    setShown(shown + JOB_BOARD_PAGE_SIZE);
  };

  const remaining = Math.max(0, results.length - shown);
  const updated = updatedLabel(status?.updatedAt ?? null, now);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-5 py-8 sm:px-8 sm:py-10">
        <header className="flex flex-col gap-3">
          <h1 className="text-3xl font-semibold tracking-[-0.025em] sm:text-4xl">Vagas de edição de vídeo</h1>
          <p className="text-muted-foreground max-w-[65ch] text-base sm:text-lg">
            Vagas de 6 fontes, revisadas todo dia, para quem participa de {areaName}. Sempre confira os
            detalhes na vaga original.
          </p>
          {jobs && (
            <ul className="text-muted-foreground flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <li>
                <span className="text-foreground font-medium">{jobs.length.toLocaleString("pt-BR")}</span> vagas
                abertas
              </li>
              {updated && <li>{updated}</li>}
              {counts.badges.new24h > 0 && <li>{counts.badges.new24h} novas nas últimas 24 h</li>}
            </ul>
          )}
        </header>

        {loadError ? (
          <p className="text-destructive" role="alert">
            {loadError}
          </p>
        ) : jobs === null ? (
          <JobBoardSkeleton />
        ) : jobs.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <span className="bg-card flex size-12 items-center justify-center rounded-2xl">
              <BriefcaseBusiness className="size-5" aria-hidden />
            </span>
            <p className="text-muted-foreground text-lg">
              Nenhuma vaga aberta agora. A lista é atualizada todo dia de manhã.
            </p>
          </div>
        ) : (
          <>
            <JobFiltersBar
              filters={filters}
              sort={sort}
              counts={counts}
              total={jobs.length}
              onChange={changeFilters}
              onSortChange={changeSort}
            />

            <section aria-label="Vagas" className="flex flex-col gap-4">
              <div className="flex min-h-9 items-center gap-4">
                <p className="text-muted-foreground text-sm tabular-nums" aria-live="polite">
                  {results.length === 1 ? "1 vaga" : `${results.length.toLocaleString("pt-BR")} vagas`}
                </p>
                {filtering && results.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-foreground"
                    onClick={() => changeFilters(EMPTY_JOB_FILTERS)}
                  >
                    Limpar filtros
                  </Button>
                )}
              </div>
              {results.length === 0 ? (
                <div className="flex flex-col items-start gap-3">
                  <p className="text-muted-foreground text-lg">Nenhuma vaga com esses filtros.</p>
                  <Button variant="outline" onClick={() => changeFilters(EMPTY_JOB_FILTERS)}>
                    Limpar filtros
                  </Button>
                </div>
              ) : (
                // Enquanto a lista adiada não alcança o filtro, a grade fica um pouco apagada.
                <ul
                  className={`grid gap-4 transition-opacity duration-150 md:grid-cols-2${
                    deferredFilters !== filters ? " opacity-60" : ""
                  }`}
                >
                  {results.slice(0, shown).map((job, index) => (
                    <li key={job.id} className="flex">
                      <JobCard
                        job={job}
                        now={now}
                        // Só as vagas novas do "Mostrar mais" entram com fade.
                        className={index >= firstNew ? "animate-in fade-in-0 slide-in-from-bottom-2 ease-spring-soft w-full duration-300" : "w-full"}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {remaining > 0 && (
                <Button variant="outline" className="self-center" onClick={showMore}>
                  Mostrar mais vagas ({remaining.toLocaleString("pt-BR")} restantes)
                </Button>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
