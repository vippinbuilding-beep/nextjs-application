import styles from "./kelin-vaz.module.css";

export const KELIN_COVER_SRC = "/storefronts/kelin-vaz/livro-capa.webp";
/** Dimensões da capa recortada (fundo transparente). */
export const KELIN_COVER_WIDTH = 855;
export const KELIN_COVER_HEIGHT = 1294;

/** Classe que troca os tokens do tema pelas cores da capa (claro e escuro). */
export const kelinTokensClassName = styles.tokens;

/** Nome no estilo do título do livro (Montserrat extra-negrito, caixa alta). */
export const kelinTitleClassName = styles.title;
/** Bio em Lora itálico, como as citações da página do livro. */
export const kelinBioClassName = styles.bio;
