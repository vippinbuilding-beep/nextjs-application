import { cn } from "../lib/utils";

interface ScreenLoadingProps {
  /** Texto exibido abaixo do indicador. Sem ele, só o indicador aparece. */
  title?: string;
  /** Texto secundário, opcional. */
  description?: string;
  className?: string;
}

/**
 * Loading em tela cheia: fundo liso do tema e um anel girando no centro.
 *
 * Use para estados de carregamento de página inteira (ex.: enquanto a sessão
 * carrega ou uma rota é resolvida). Para um spinner inline pequeno, use o
 * componente {@link Loading}.
 */
export function ScreenLoading({ title, description, className }: ScreenLoadingProps) {
  return (
    <main
      className={cn(
        "flex min-h-svh flex-col items-center justify-center gap-4 bg-background p-4 text-center",
        className,
      )}
    >
      <span
        aria-hidden
        className="size-6 animate-spin rounded-full border-2 border-muted border-t-foreground"
      />

      {title && (
        <div className="flex flex-col gap-1">
          <p className="text-base font-medium">{title}</p>
          {description && (
            <p className="text-muted-foreground max-w-64 text-sm">{description}</p>
          )}
        </div>
      )}

      <span className="sr-only" role="status">
        {title ?? "Carregando..."}
      </span>
    </main>
  );
}
