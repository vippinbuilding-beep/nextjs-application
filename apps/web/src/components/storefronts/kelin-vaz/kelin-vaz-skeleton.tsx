import { cn } from "@vippin/ui/lib/utils";

import { kelinFontVariables } from "./kelin-vaz-fonts";
import styles from "./kelin-vaz.module.css";

/** Bloco do esqueleto: areia da capa com o mesmo pulso barato do padrão. */
function Block({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("animate-pulse rounded-[4px] bg-[var(--kv-sand)] motion-reduce:animate-none", className)}
    />
  );
}

/**
 * Esqueleto da página do livro da Kelin Vaz, com o mesmo cabeçalho e as mesmas
 * proporções da página real, para a troca não "pular".
 */
export function KelinVazSkeleton({ handle = "Kelin Vaz" }: { handle?: string }) {
  return (
    <main className={cn(styles.root, kelinFontVariables)}>
      <span className="sr-only" role="status">
        Carregando…
      </span>
      <header className="mx-auto flex max-w-[1240px] items-center justify-between gap-4 px-5 py-6 sm:px-8 sm:py-7">
        <span className="text-xl font-extrabold tracking-[0.08em] uppercase">{handle}</span>
        <Block className="h-4 w-32" />
      </header>

        <div className="mx-auto flex max-w-[1240px] flex-col gap-12 px-5 pt-2 pb-24 sm:px-8 lg:flex-row lg:items-start">
          <div className="flex min-w-0 flex-col gap-10 lg:flex-[999_1_560px]">
            <Block className="min-h-[420px] sm:min-h-[520px]" />
            <div className="flex flex-col gap-4">
              <Block className="h-3 w-48 bg-[var(--kv-red)] opacity-40" />
              <Block className="h-12 w-4/5" />
              <Block className="h-4 w-2/3" />
              <Block className="h-9 w-40" />
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-5 lg:flex-[1_1_380px] rounded-[4px] border border-t-[6px] border-[var(--kv-line)] border-t-[var(--kv-red)] bg-[var(--kv-surface)] p-6 sm:p-7">
            <Block className="h-[104px]" />
            <Block className="h-4 w-1/3" />
            <Block className="h-12" />
            <Block className="h-12" />
            <Block className="h-14 bg-[var(--kv-red)] opacity-40" />
          </div>
        </div>
    </main>
  );
}
