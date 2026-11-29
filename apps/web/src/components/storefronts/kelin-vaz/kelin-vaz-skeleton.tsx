import { cn } from "@vippin/ui/lib/utils";

import { KelinMark } from "./kelin-vaz-art";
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
 * Esqueleto da vitrine da Kelin Vaz, com o mesmo cabeçalho e as mesmas
 * proporções das páginas reais, para a troca não "pular".
 */
export function KelinVazSkeleton({
  variant,
  handle = "Kelin Vaz",
}: {
  variant: "profile" | "product";
  handle?: string;
}) {
  return (
    <main className={cn(styles.root, kelinFontVariables)}>
      <span className="sr-only" role="status">
        Carregando…
      </span>
      <header className="mx-auto flex max-w-[1240px] items-center justify-between gap-4 px-5 py-6 sm:px-8 sm:py-7">
        <div className="flex items-center gap-3">
          <KelinMark className="size-[30px]" />
          <span className="text-xl font-extrabold tracking-[0.08em] uppercase">{handle}</span>
        </div>
        <Block className="h-4 w-32" />
      </header>

      {variant === "product" ? (
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-start gap-12 px-5 pt-2 pb-24 sm:px-8">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-10">
            <Block className="min-h-[420px] sm:min-h-[520px]" />
            <div className="flex flex-col gap-4">
              <Block className="h-3 w-48 bg-[var(--kv-red)] opacity-40" />
              <Block className="h-12 w-4/5" />
              <Block className="h-4 w-2/3" />
              <Block className="h-9 w-40" />
            </div>
          </div>
          <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-5 rounded-[4px] border border-t-[6px] border-[var(--kv-line)] border-t-[var(--kv-red)] bg-white p-6 sm:p-7">
            <Block className="h-[104px]" />
            <Block className="h-4 w-1/3" />
            <Block className="h-12" />
            <Block className="h-12" />
            <Block className="h-14 bg-[var(--kv-red)] opacity-40" />
          </div>
        </div>
      ) : (
        <>
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-12 px-5 pt-6 sm:px-8 sm:pt-8">
            <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-6">
              <Block className="h-3 w-56 bg-[var(--kv-red)] opacity-40" />
              <Block className="h-16 w-11/12 sm:h-20" />
              <Block className="h-16 w-3/4 sm:h-20" />
              <Block className="h-5 w-2/3" />
              <Block className="h-[52px] w-56 bg-[var(--kv-red)] opacity-40" />
            </div>
            <div className="flex min-w-0 flex-[1_1_380px] justify-center py-6">
              <Block className="aspect-[1036/1518] w-[78%] max-w-[360px]" />
            </div>
          </div>
          <Block className="mt-6 h-[220px] rounded-none sm:h-[360px]" />
        </>
      )}
    </main>
  );
}
