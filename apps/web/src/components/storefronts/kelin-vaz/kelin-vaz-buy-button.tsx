"use client";

import { ArrowDown } from "lucide-react";
import type { MouseEvent } from "react";

/**
 * "Comprar" ao lado do preço, só quando o checkout cai para baixo da
 * apresentação (celular e tablet): rola até ele e põe o foco no título
 * "Finalizar compra". Sem JS, a âncora já leva até lá.
 */
export function KelinVazBuyButton({ targetId }: { targetId: string }) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    const target = document.getElementById(targetId);
    if (!target) return;
    event.preventDefault();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    target.focus({ preventScroll: true });
    history.replaceState(null, "", `#${targetId}`);
  }

  return (
    <a
      href={`#${targetId}`}
      onClick={handleClick}
      className="interactive-press inline-flex min-h-12 items-center justify-center gap-2 rounded-[2px] bg-[var(--kv-red)] px-7 text-sm font-bold tracking-[0.1em] text-[var(--kv-on-red)] focus-visible:ring-2 focus-visible:ring-[var(--kv-red)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--kv-paper)] focus-visible:outline-none lg:hidden"
    >
      COMPRAR <ArrowDown className="size-4" aria-hidden="true" />
    </a>
  );
}
