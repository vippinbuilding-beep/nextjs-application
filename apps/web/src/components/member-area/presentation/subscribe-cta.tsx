"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";

interface SubscribeCtaProps {
  label: string;
  /** Âncora do modal de checkout (padrão `#participar`). */
  href?: string;
}

/**
 * Botão de entrar exibido no celular/tablet abaixo da linha de fatos.
 * Quando ele sai da tela por cima, uma cópia fixa aparece no rodapé.
 * A barra é `fixed` (não empurra nada); o fim da página reserva a altura
 * dela com um espaçador para não cobrir o último conteúdo.
 */
export function SubscribeCta({ label, href = "#participar" }: SubscribeCtaProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const [pastTop, setPastTop] = useState(false);

  useEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === anchor) {
          setPastTop(!entry.isIntersecting && entry.boundingClientRect.top < 0);
        }
      }
    });
    observer.observe(anchor);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div ref={anchorRef}>
        <Button asChild size="lg" className="w-full">
          <a href={href}>{label}</a>
        </Button>
      </div>
      <div
        inert={!pastTop}
        className={cn(
          "border-border bg-background/95 fixed inset-x-0 bottom-0 z-30 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden",
          "ease-spring-soft transition-[opacity,transform] duration-300",
          pastTop ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-full opacity-0"
        )}
      >
        <Button asChild size="lg" className="w-full">
          <a href={href}>{label}</a>
        </Button>
      </div>
    </>
  );
}
