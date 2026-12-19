"use client";

import { useLayoutEffect, useRef, useState } from "react";

/** Texto da avaliação em até 3 linhas, com "Ver mais" só quando passa disso. */
export function ReviewText({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || expanded) return;
    const check = () =>
      setOverflows(element.scrollHeight > element.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded]);

  return (
    <div className="flex flex-col items-start gap-1">
      <p
        ref={ref}
        className={
          expanded
            ? "whitespace-pre-line break-words"
            : "line-clamp-3 whitespace-pre-line break-words"
        }
      >
        {text}
      </p>
      {overflows && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="text-muted-foreground hover:text-foreground text-sm font-medium transition-colors"
        >
          {expanded ? "Ver menos" : "Ver mais"}
        </button>
      )}
    </div>
  );
}
