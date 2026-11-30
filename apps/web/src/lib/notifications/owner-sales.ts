import "server-only";

import { formatBRL } from "@vippin/core/domain/money";
import type { AskMeQuestion } from "@vippin/core/models/ask-me-question";
import type { Order } from "@vippin/core/models/order";
import { createNotification, productPublicPath } from "@/lib/notifications/dispatch";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

/**
 * Avisa os donos da Vippin (allowlist `admin_users`) de cada venda da
 * plataforma, como notificação in-app do tipo `platform_sale`. O aviso chega
 * pelo mesmo caminho das notificações do criador (realtime → toast →
 * "plim plim" em `sale-sound.ts`), com a Vippin aberta.
 *
 * Só admins que já entraram com Google têm `user_id`; os demais são pulados.
 * Nunca lança: uma falha aqui não pode quebrar a confirmação do pagamento.
 */

type SaleKind = "order" | "ask_me";

async function ownerUserIds(): Promise<string[]> {
  const { data, error } = await createSupabaseAdminClient()
    .from("admin_users")
    .select("user_id")
    .not("user_id", "is", null);
  if (error || !data) {
    if (error) console.error("[owner-sales] failed to list owners:", error.message);
    return [];
  }
  return [...new Set(data.map((row) => row.user_id as string))];
}

/** Webhook e polling do comprador podem chegar juntos: um aviso por venda e dono. */
async function alreadyNotified(userId: string, saleId: string): Promise<boolean> {
  const { count } = await createSupabaseAdminClient()
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("type", "platform_sale")
    .eq("metadata->>saleId", saleId);
  return (count ?? 0) > 0;
}

async function notifyOwners(input: {
  kind: SaleKind;
  saleId: string;
  title: string;
  body: string;
  href?: string;
  amountCents: number;
}): Promise<void> {
  try {
    const owners = await ownerUserIds();
    await Promise.all(
      owners.map(async (userId) => {
        if (await alreadyNotified(userId, input.saleId)) return;
        await createNotification({
          userId,
          type: "platform_sale",
          title: input.title,
          body: input.body,
          href: input.href,
          metadata: {
            kind: input.kind,
            saleId: input.saleId,
            amountCents: input.amountCents,
          },
        });
      })
    );
  } catch (err) {
    console.error("[owner-sales] notify failed:", err instanceof Error ? err.message : err);
  }
}

type CreatorRow = {
  slug: string | null;
  display_name: string | null;
  name: string | null;
  creator_name?: string | null;
};

function creatorLabel(creator: CreatorRow | null | undefined): string {
  if (!creator) return "um criador";
  if (creator.slug) return `@${creator.slug}`;
  return creator.creator_name ?? creator.display_name ?? creator.name ?? "um criador";
}

/** Chamado uma vez por pedido, logo depois da transição atômica `pending -> paid`. */
export async function notifyOwnersOfOrderSale(order: Order): Promise<void> {
  const { data } = await createSupabaseAdminClient()
    .from("products")
    .select("title, slug, profiles(slug, display_name, name)")
    .eq("id", order.productId)
    .maybeSingle();
  const product = data as unknown as {
    title: string;
    slug: string;
    profiles: CreatorRow | null;
  } | null;
  const creator = product?.profiles ?? null;

  await notifyOwners({
    kind: "order",
    saleId: `order:${order.id}`,
    title: `Venda na Vippin: ${formatBRL(order.amountCents)}`,
    body:
      `${creatorLabel(creator)} vendeu "${product?.title ?? "um produto"}". ` +
      `Taxa Vippin: ${formatBRL(order.platformFeeCents)}.`,
    href:
      creator?.slug && product?.slug
        ? productPublicPath(creator.slug, product.slug)
        : undefined,
    amountCents: order.amountCents,
  });
}

/** Chamado uma vez por pergunta, logo depois de ela virar `awaiting_response`. */
export async function notifyOwnersOfAskMeSale(question: AskMeQuestion): Promise<void> {
  const { data: creator } = await createSupabaseAdminClient()
    .from("profiles")
    .select("slug, display_name, name, creator_name")
    .eq("id", question.creatorId)
    .maybeSingle();

  await notifyOwners({
    kind: "ask_me",
    saleId: `ask_me:${question.id}`,
    title: `Venda na Vippin: ${formatBRL(question.amountCents)}`,
    body: `${creatorLabel(creator as CreatorRow | null)} recebeu uma pergunta paga no Me pergunte.`,
    href: (creator as CreatorRow | null)?.slug ? `/@${(creator as CreatorRow).slug}` : undefined,
    amountCents: question.amountCents,
  });
}
