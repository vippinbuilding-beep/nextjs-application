import "server-only";

import { slugify, slugWithNumericSuffix } from "@/lib/slug";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

/** Mirrors `private.claim_profile_slug` — server-only, uses service role. */
export async function claimProfileSlug(
  userId: string,
  desired: string
): Promise<string> {
  const admin = createSupabaseAdminClient();
  const base = slugify(desired, "criador");
  let candidate = base;
  let suffix = 1;

  while (true) {
    const { count, error } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("slug", candidate)
      .neq("id", userId);

    if (error) throw new Error(error.message);
    if (!count) return candidate;

    suffix += 1;
    candidate = slugWithNumericSuffix(base, suffix);
  }
}

/**
 * Product slugs that would collide with static routes under `/@{slug}/...`
 * (área de membros). Mirrors the `products_slug_not_reserved` CHECK.
 */
const RESERVED_PRODUCT_SLUGS = new Set(["membros", "eventos", "videos", "gravacoes"]);

/** Mirrors `private.claim_product_slug` — server-only, uses service role. */
export async function claimProductSlug(
  userId: string,
  desired: string
): Promise<string> {
  const admin = createSupabaseAdminClient();
  const base = slugify(desired, "produto");
  let candidate = base;
  let suffix = 1;

  while (true) {
    if (RESERVED_PRODUCT_SLUGS.has(candidate)) {
      suffix += 1;
      candidate = slugWithNumericSuffix(base, suffix);
      continue;
    }

    const { count, error } = await admin
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("creator_id", userId)
      .eq("slug", candidate);

    if (error) throw new Error(error.message);
    if (!count) return candidate;

    suffix += 1;
    candidate = slugWithNumericSuffix(base, suffix);
  }
}
