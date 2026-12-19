import { COVER_TAG_LABEL, type CoverTag } from "@/lib/member-area/cover-tag";
import { cn } from "@vippin/ui/lib/utils";

/** Netflix-style tag pinned to the bottom center of a cover. */
export function CoverTagBadge({ tag, className }: { tag: CoverTag | null | undefined; className?: string }) {
  if (!tag) return null;
  return (
    <span
      className={cn(
        "pointer-events-none absolute bottom-0 left-1/2 z-10 -translate-x-1/2 rounded-t-md px-2.5 pt-1 pb-0.5 text-[13px] leading-none font-semibold whitespace-nowrap",
        tag === "live" ? "bg-member-live text-white" : "bg-white text-black",
        className,
      )}
    >
      {COVER_TAG_LABEL[tag]}
    </span>
  );
}
