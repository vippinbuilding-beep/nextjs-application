import { COVER_TAG_LABEL, type CoverTag } from "@/lib/member-area/cover-tag";
import { cn } from "@vippin/ui/lib/utils";

/** Netflix-style tag pinned to the bottom center of a cover. */
export function CoverTagBadge({ tag, className }: { tag: CoverTag | null | undefined; className?: string }) {
  if (!tag) return null;
  return (
    <span
      className={cn(
        "pointer-events-none absolute bottom-0 left-1/2 z-10 -translate-x-1/2 rounded-t-lg px-4 pt-1.5 pb-1 text-[15px] leading-none font-bold tracking-[-0.01em] whitespace-nowrap shadow-[0_-4px_16px_rgba(0,0,0,0.35)] sm:px-5 sm:text-base",
        tag === "live" ? "bg-member-live text-white" : "bg-white text-black",
        className,
      )}
    >
      {COVER_TAG_LABEL[tag]}
    </span>
  );
}
