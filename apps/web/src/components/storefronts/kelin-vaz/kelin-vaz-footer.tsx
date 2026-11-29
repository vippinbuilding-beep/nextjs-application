import { ArrowRight } from "lucide-react";
import Link from "next/link";

import styles from "./kelin-vaz.module.css";

export const KELIN_COVER_SRC = "/storefronts/kelin-vaz/livro-capa.webp";
/** Dimensões da capa recortada (fundo transparente). */
export const KELIN_COVER_WIDTH = 855;
export const KELIN_COVER_HEIGHT = 1294;

/** Classe que troca os tokens do tema pelas cores da capa (tela padrão). */
export const kelinTokensClassName = styles.tokens;

/**
 * Rodapé vermelho da vitrine: o nome da autora e um convite para quem chegou
 * aqui criar a própria loja na Vippin.
 */
export function KelinVazFooter({ handle }: { handle: string }) {
  return (
    <footer className="mt-auto bg-[#c8452f] text-white">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-6 px-5 py-10 sm:px-8">
        <div className="flex flex-col gap-1">
          <span className="text-xl font-extrabold tracking-[0.08em] uppercase">{handle}</span>
          <span className="text-sm text-white/85">Pagamento via Pix e entrega pelos Correios</span>
        </div>
        <Link
          href="/"
          className="group inline-flex min-h-12 items-center gap-3 rounded-full bg-white px-6 text-sm font-semibold text-[#1c1c1c] transition-transform duration-200 ease-spring hover:-translate-y-0.5"
        >
          Venda seus produtos também: crie sua loja na Vippin
          <ArrowRight
            className="size-4 transition-transform duration-200 ease-spring group-hover:translate-x-1"
            aria-hidden="true"
          />
        </Link>
      </div>
    </footer>
  );
}
