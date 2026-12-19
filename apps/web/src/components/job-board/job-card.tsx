"use client";

import { ExternalLink } from "lucide-react";
import { useState } from "react";

import {
  JOB_SOURCES,
  formatJobAge,
  formatPayLabel,
  formatSubscribers,
  safeHttpsUrl,
} from "@vippin/core/domain/job-board";
import type { JobPost } from "@vippin/core/models/job-post";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { cn } from "@vippin/ui/lib/utils";

import { LangFlag } from "./lang-flag";
import { SourceLogo } from "./source-logo";

function Tag({ children, accent = false }: { children: React.ReactNode; accent?: boolean }) {
  return (
    <li
      className={cn(
        "rounded-full px-2.5 py-1 text-xs font-medium",
        // Sem `bg-secondary`: na área de membros ele é quase branco, e o cinza
        // por cima ficava com contraste ~2:1. `accent` é o cinza do cartão.
        accent ? "bg-foreground text-background" : "bg-accent text-foreground/80"
      )}
    >
      {children}
    </li>
  );
}

/** Uma vaga. Todo texto vem do banco e entra como texto (sem HTML). */
export function JobCard({ job, now, className }: { job: JobPost; now: Date; className?: string }) {
  const avatar = safeHttpsUrl(job.avatarUrl);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const url = safeHttpsUrl(job.url);
  const byline = formatSubscribers(job.subscribers) || JOB_SOURCES[job.source].label;
  const place = job.workMode === "remota" ? job.location : job.city || job.location;
  const tags = [
    job.isGoodPay && { key: "pay", label: "Paga bem", accent: true },
    job.beginnerOk && { key: "beginner", label: "Aceita iniciante" },
    job.paidTrial && { key: "trial", label: "Trial pago" },
    job.workMode !== "remota" && { key: "mode", label: job.workMode === "híbrida" ? "Híbrida" : "Presencial" },
    place && { key: "place", label: place },
    job.format !== "Outro" && { key: "format", label: job.format },
    job.niche && { key: "niche", label: job.niche },
    job.jobType && { key: "type", label: job.jobType },
  ].filter((tag): tag is { key: string; label: string; accent?: boolean } => Boolean(tag));

  return (
    <Card variant="outline" className={cn("gap-4 rounded-2xl px-5 py-5", className)}>
      <div className="flex items-center gap-3">
        {avatar && !avatarFailed ? (
          // Logo vem de domínios externos variados e cai no logo da fonte se falhar.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatar}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="bg-muted size-11 shrink-0 rounded-xl object-cover"
          />
        ) : (
          <SourceLogo source={job.source} />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{job.employerName || JOB_SOURCES[job.source].label}</span>
          <span className="text-muted-foreground flex min-w-0 gap-3 text-sm">
            <span className="truncate">{byline}</span>
            <span className="shrink-0 tabular-nums">{formatJobAge(job.postedAt, now)}</span>
          </span>
        </div>
        <LangFlag lang={job.lang} />
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="text-lg leading-snug font-semibold">{job.title}</h3>
        <p className={cn("font-medium tabular-nums", job.pay ? "text-foreground" : "text-muted-foreground")}>
          {formatPayLabel(job.pay)}
        </p>
      </div>

      {job.summary && <p className="text-muted-foreground leading-relaxed">{job.summary}</p>}

      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Detalhes">
          {tags.map((tag) => (
            <Tag key={tag.key} accent={tag.accent}>
              {tag.label}
            </Tag>
          ))}
        </ul>
      )}

      {url && (
        // `mt-auto`: na grade de duas colunas, os botões ficam alinhados na base.
        <Button asChild variant="secondary" className="mt-auto self-start">
          <a href={url} target="_blank" rel="noopener noreferrer nofollow">
            Aplicar
            <ExternalLink aria-hidden />
            <span className="sr-only">(abre a vaga original em {JOB_SOURCES[job.source].label})</span>
          </a>
        </Button>
      )}
    </Card>
  );
}
