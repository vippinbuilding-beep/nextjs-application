// Vitrines próprias de criadores (`profiles.storefront_theme`).
// Cada tema precisa estar também no CHECK `profiles_storefront_theme_valid`.

export const STOREFRONT_THEMES = ["kelin-vaz"] as const;

export type StorefrontTheme = (typeof STOREFRONT_THEMES)[number];

/**
 * Slug do criador → tema, só para o `loading.tsx`: o esqueleto aparece antes
 * de qualquer dado do banco, então a vitrine é reconhecida pela URL. Se o slug
 * mudar, o pior caso é cair no esqueleto padrão.
 */
export const STOREFRONT_THEME_BY_SLUG: Record<string, StorefrontTheme> = {
  kelinvaz: "kelin-vaz",
};

export function isStorefrontTheme(value: unknown): value is StorefrontTheme {
  return (
    typeof value === "string" &&
    (STOREFRONT_THEMES as readonly string[]).includes(value)
  );
}
