import type { NextRequest } from "next/server";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { createSupabaseServerClient } from "@vippin/supabase/client/server";
import { createPhysicalCheckout } from "@/lib/shipping/physical-checkout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Opens a PIX checkout for a product.
 *
 * The buyer must be authenticated. The amount (price + freight) and the
 * platform/creator split are computed server-side — never trusted from the
 * client (see `createPhysicalCheckout`). Returns the QR code artifacts for the browser
 * to render; the payment is confirmed later via webhook/status poll.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const server = await createSupabaseServerClient();
  const {
    data: { user },
  } = await server.auth.getUser();
  if (!user) {
    return Response.json({ error: "Não autenticado." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  const { data: product } = await admin
    .from("products")
    .select("id, creator_id, title, price_cents, status, type")
    .eq("id", id)
    .maybeSingle();

  if (!product || product.status !== "active") {
    return Response.json({ error: "Produto não encontrado." }, { status: 404 });
  }

  // Only physical products exist: delivery address + freight quote + escrow.
  if (product.type !== "physical") {
    return Response.json({ error: "Produto não encontrado." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const result = await createPhysicalCheckout({
    productId: id,
    buyerId: user.id,
    buyerEmail: user.email,
    body,
  });
  return Response.json(result.body, { status: result.status });
}
