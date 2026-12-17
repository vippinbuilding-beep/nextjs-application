"use client";

import { BriefcaseBusiness } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { memberJobsPath } from "@vippin/core/domain/job-board";
import { jobBoardRepository } from "@vippin/supabase/factories/repository-factory";
import { Section } from "@vippin/ui/page-shell";

/** Só um aviso para o criador: quem liga a página de vagas é o admin (D2). */
export function JobsBoardNotice({ areaId, creatorSlug }: { areaId: string; creatorSlug?: string | null }) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    jobBoardRepository
      .isEnabledForArea(areaId)
      .then((value) => {
        if (!cancelled) setEnabled(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [areaId]);

  if (!enabled) return null;
  return (
    <Section title="Vagas de edição de vídeo">
      <div className="flex flex-wrap items-center gap-4">
        <span className="bg-secondary text-secondary-foreground flex size-12 items-center justify-center rounded-2xl">
          <BriefcaseBusiness className="size-5" aria-hidden />
        </span>
        <p className="text-muted-foreground max-w-[65ch] text-lg">
          A página de vagas está ligada na sua área. Todos os membros veem o item Vagas no menu.
        </p>
        {creatorSlug && (
          <Link href={memberJobsPath(creatorSlug)} className="text-link font-medium hover:underline">
            Abrir vagas
          </Link>
        )}
      </div>
    </Section>
  );
}
