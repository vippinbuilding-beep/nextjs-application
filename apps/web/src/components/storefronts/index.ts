// Vitrines próprias de criadores (`profiles.storefront_theme`).
// Cada tema precisa estar também no CHECK `profiles_storefront_theme_valid`.

export const STOREFRONT_THEMES = ["kelin-vaz"] as const;

export type StorefrontTheme = (typeof STOREFRONT_THEMES)[number];

export function isStorefrontTheme(value: unknown): value is StorefrontTheme {
  return (
    typeof value === "string" &&
    (STOREFRONT_THEMES as readonly string[]).includes(value)
  );
}
