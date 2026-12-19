"use client";

import { Search } from "lucide-react";

import {
  GOOD_PAY_FLOOR_USD,
  JOB_FORMATS,
  JOB_LANGS,
  JOB_SOURCE_IDS,
  JOB_SOURCES,
  type JobBadge,
  type JobFacetCounts,
  type JobFilters,
  type JobSort,
  type JobWorkModeFilter,
} from "@vippin/core/domain/job-board";
import type { JobFormat, JobLang, JobOrigin, JobSource } from "@vippin/core/models/job-post";
import { Input } from "@vippin/ui/input";
import { cn } from "@vippin/ui/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@vippin/ui/select";

import { LANG_LABELS } from "./lang-flag";

const ALL = "all";

const BADGES: { id: JobBadge; label: string }[] = [
  { id: "new24h", label: "Novas 24h" },
  { id: "goodPay", label: "Paga bem" },
  { id: "beginner", label: "Aceita iniciante" },
  { id: "paidTrial", label: "Trial pago" },
];

const WORK_MODES: { id: JobWorkModeFilter; label: string }[] = [
  { id: "remote", label: "Remota" },
  { id: "onsite", label: "Presencial ou híbrida" },
];

const ORIGINS: { id: JobOrigin; label: string }[] = [
  { id: "gringa", label: "Gringa" },
  { id: "brasileira", label: "Brasileira" },
];

const floors = GOOD_PAY_FLOOR_USD;
const GOOD_PAY_NOTE = `Em dólar, pelo valor máximo: US$ ${floors.hora}/hora, ${floors["vídeo"]}/vídeo, ${floors.projeto}/projeto, ${floors.semana}/semana, ${floors["mês"].toLocaleString("pt-BR")}/mês ou ${floors.ano.toLocaleString("pt-BR")}/ano.`;

function Pill({
  active,
  onClick,
  children,
  count,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  count?: number;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        // Preenchido em vez de borda: a borda (#26262b sobre #0a0a0b) quase não
        // aparecia. O rótulo fica no texto principal e a contagem no cinza.
        "interactive-press inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
        active ? "bg-secondary text-secondary-foreground" : "bg-card text-foreground hover:bg-accent"
      )}
    >
      {children}
      {count != null && (
        <span className={cn("tabular-nums", active ? "text-secondary-foreground/70" : "text-muted-foreground")}>
          {count}
        </span>
      )}
    </button>
  );
}

function FacetSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  allLabel,
}: {
  label: string;
  value: T | null;
  options: { id: T; label: string; count?: number }[];
  onChange: (value: T | null) => void;
  allLabel: string;
}) {
  return (
    <Select value={value ?? ALL} onValueChange={(next) => onChange(next === ALL ? null : (next as T))}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.label}
            {option.count != null && <span className="text-muted-foreground"> {option.count}</span>}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface JobFiltersBarProps {
  filters: JobFilters;
  sort: JobSort;
  counts: JobFacetCounts;
  total: number;
  onChange: (filters: JobFilters) => void;
  onSortChange: (sort: JobSort) => void;
}

/** Busca, seletores (só as opções presentes, com contagem), fontes e selos. */
export function JobFiltersBar({ filters, sort, counts, total, onChange, onSortChange }: JobFiltersBarProps) {
  const set = (patch: Partial<JobFilters>) => onChange({ ...filters, ...patch });
  const present = <K extends string>(record: Partial<Record<K, number>>, ids: readonly K[]) =>
    ids.filter((id) => (record[id] ?? 0) > 0);

  const toggleBadge = (badge: JobBadge) =>
    set({
      badges: filters.badges.includes(badge)
        ? filters.badges.filter((b) => b !== badge)
        : [...filters.badges, badge],
    });

  return (
    <div className="flex flex-col gap-5">
      <div className="relative">
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
          aria-hidden
        />
        <Input
          type="search"
          value={filters.query}
          onChange={(event) => set({ query: event.target.value })}
          placeholder="Buscar por nicho, formato, programa..."
          aria-label="Buscar vagas"
          className="pl-10"
        />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <FacetSelect<JobFormat>
          label="Formato"
          allLabel="Todos os formatos"
          value={filters.format}
          options={present(counts.format, JOB_FORMATS).map((id) => ({ id, label: id, count: counts.format[id] }))}
          onChange={(format) => set({ format })}
        />
        <FacetSelect<JobWorkModeFilter>
          label="Modalidade"
          allLabel="Qualquer modalidade"
          value={filters.workMode}
          options={WORK_MODES.filter((m) => (counts.workMode[m.id] ?? 0) > 0).map((m) => ({
            ...m,
            count: counts.workMode[m.id],
          }))}
          onChange={(workMode) => set({ workMode })}
        />
        <FacetSelect<JobOrigin>
          label="Origem"
          allLabel="Gringa e brasileira"
          value={filters.origin}
          options={ORIGINS.filter((o) => (counts.origin[o.id] ?? 0) > 0).map((o) => ({
            ...o,
            count: counts.origin[o.id],
          }))}
          onChange={(origin) => set({ origin })}
        />
        <FacetSelect<JobLang>
          label="Idioma"
          allLabel="Todos os idiomas"
          value={filters.lang}
          options={present(counts.lang, JOB_LANGS).map((id) => ({ id, label: LANG_LABELS[id], count: counts.lang[id] }))}
          onChange={(lang) => set({ lang })}
        />
        <div className="col-span-2 md:col-span-1">
          <Select value={sort} onValueChange={(next) => onSortChange(next as JobSort)}>
            <SelectTrigger aria-label="Ordenar">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="recent">Mais recentes</SelectItem>
              <SelectItem value="pay">Maior valor</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Fonte">
        <Pill active={filters.source === null} onClick={() => set({ source: null })} count={total}>
          Todas
        </Pill>
        {present<JobSource>(counts.source, JOB_SOURCE_IDS).map((source) => (
          <Pill
            key={source}
            active={filters.source === source}
            onClick={() => set({ source: filters.source === source ? null : source })}
            count={counts.source[source]}
          >
            {JOB_SOURCES[source].label}
          </Pill>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Selos">
          {BADGES.map((badge) => (
            <Pill
              key={badge.id}
              active={filters.badges.includes(badge.id)}
              onClick={() => toggleBadge(badge.id)}
              count={counts.badges[badge.id]}
            >
              {badge.label}
            </Pill>
          ))}
        </div>
        {/* As notas só aparecem quando valem: antes o critério do Paga bem ficava sempre na tela. */}
        {filters.badges.includes("goodPay") && (
          <p className="text-muted-foreground max-w-[65ch] text-sm">Paga bem: {GOOD_PAY_NOTE}</p>
        )}
        {sort === "pay" && (
          <p className="text-muted-foreground max-w-[65ch] text-sm">
            Maior valor ordena sem olhar o período. Para comparar, ligue Paga bem e escolha um formato.
          </p>
        )}
      </div>
    </div>
  );
}
