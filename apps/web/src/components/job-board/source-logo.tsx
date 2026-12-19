import { JOB_SOURCES } from "@vippin/core/domain/job-board";
import type { JobSource } from "@vippin/core/models/job-post";
import { cn } from "@vippin/ui/lib/utils";

/**
 * Logo de fallback da fonte (quando a vaga não tem foto ou ela falha). As
 * cores das marcas só aparecem aqui; o resto da página usa tokens.
 */
const MARKS: Record<JobSource, { text: string; className: string }> = {
  ytjobs: { text: "YT", className: "bg-[#ff0033] text-white" },
  himalayas: { text: "H", className: "bg-[#4f46e5] text-white" },
  linkedin: { text: "in", className: "bg-[#0a66c2] text-white" },
  indeed: { text: "id", className: "bg-[#003a9b] text-white" },
  x: { text: "X", className: "bg-[#0f1419] text-white dark:bg-white dark:text-[#0f1419]" },
  reddit: { text: "r/", className: "bg-[#ff4500] text-white" },
};

export function SourceLogo({ source, className }: { source: JobSource; className?: string }) {
  const mark = MARKS[source];
  return (
    <span
      role="img"
      aria-label={JOB_SOURCES[source].label}
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-xl text-sm font-semibold",
        mark.className,
        className
      )}
    >
      <span aria-hidden>{mark.text}</span>
    </span>
  );
}
