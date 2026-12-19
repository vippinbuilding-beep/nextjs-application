/** Limites das colunas de texto cru (CHECK de `job_posts`). */
export const RAW_TITLE_MAX = 500;
export const RAW_TEXT_MAX = 20000;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

/**
 * HTML das descrições vira texto simples: blocos viram linhas, itens de lista
 * viram "- item", entidades são resolvidas e scripts somem. O texto só vai
 * para a IA (nunca é mostrado como HTML).
 */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  const text = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|ul|ol|tr|blockquote|section)>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .replace(/ /g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** Corta no limite da coluna. */
export function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

/** Valor em dinheiro vira centavos (inteiro, não negativo). */
export function toCents(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/**
 * Data sem hora (`2026-12-16`, `12/16/2026`, ou com a hora zerada em UTC como
 * o LinkedIn manda: `2026-12-16T00:00:00.000Z`) vira meio-dia UTC, para não
 * trocar de dia no fuso.
 */
export function dateOnlyToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  let match = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?Z)?$/.exec(value.trim());
  if (match) return `${match[1]}-${match[2]}-${match[3]}T12:00:00.000Z`;
  match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (match) return `${match[3]}-${match[1]}-${match[2]}T12:00:00.000Z`;
  return null;
}

/** Data com hora em qualquer formato que o `Date` entenda, em ISO. */
export function toIso(value: string | number | null | undefined): string | null {
  if (value == null || value === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
