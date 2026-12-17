"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";

interface SubscribeCtaProps {
  label: string;
  /** Âncora da seção de planos. */
  targetId: string;
}

/**
 * Botão de assinar do topo. No celular, quando ele sai da tela por cima,
 * uma cópia fica fixa no rodapé (some de novo quando os planos aparecem).
 * A barra é `fixed` (não empurra nada); o fim da página reserva a altura
 * dela com um espaçador para não cobrir o último conteúdo.
 */
export function SubscribeCta({ label, targetId }: SubscribeCtaProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const [pastTop, setPastTop] = useState(false);
  const [plansVisible, setPlansVisible] = useState(false);

  useEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const plans = document.getElementById(targetId);

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === anchor) {
          setPastTop(!entry.isIntersecting && entry.boundingClientRect.top < 0);
        } else {
          setPlansVisible(entry.isIntersecting);
        }
      }
    });
    observer.observe(anchor);
    if (plans) observer.observe(plans);
    return () => observer.disconnect();
  }, [targetId]);

  const showBar = pastTop && !plansVisible;
  const href = `#${targetId}`;

  return (
    <>
      <div ref={anchorRef}>
        <Button asChild size="lg">
          <a href={href}>{label}</a>
        </Button>
      </div>
      <div
        inert={!showBar}
        className={cn(
          "border-border bg-background/95 fixed inset-x-0 bottom-0 z-30 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:hidden",
          "ease-spring-soft transition-[opacity,transform] duration-300",
          showBar ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-full opacity-0"
        )}
      >
        <Button asChild size="lg" className="w-full">
          <a href={href}>{label}</a>
        </Button>
      </div>
    </>
  );
}
