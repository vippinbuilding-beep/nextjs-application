// Dados próprios de cada execução dos testes de integração: um criador (com
// os dados para receber), um membro, área publicada, plano, produto e duas
// assinaturas encerradas para os cenários usarem. Tudo é apagado no fim
// (apagar os usuários leva o resto em cascata).
//
// Escreve no banco do Supabase configurado no .env.local. Por segurança só
// roda com VIPPIN_TEST_DB_REF igual ao ref do projeto da URL (nunca aponte
// para produção).
import "./env.ts";
import { randomUUID } from "node:crypto";

const { createSupabaseAdminClient } = await import("@vippin/supabase/client/admin");

export function assertTestDatabase(): void {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const ref = process.env.VIPPIN_TEST_DB_REF;
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  if (!ref || host !== `${ref}.supabase.co`) {
    throw new Error(
      "Testes de integração escrevem no banco: defina VIPPIN_TEST_DB_REF com o ref do projeto de teste (o mesmo da NEXT_PUBLIC_SUPABASE_URL)."
    );
  }
}

export interface Fixture {
  creatorId: string;
  memberId: string;
  areaId: string;
  planId: string;
  productId: string;
  /** Assinatura de trabalho dos cenários (começa `expirada`). */
  rowId: string;
  /** Segunda assinatura do mesmo membro (começa `expirada`). */
  otherRowId: string;
  /** Sufixo único para ids do provedor (são únicos no banco). */
  tag: string;
  cleanup(): Promise<void>;
}

async function createUser(email: string): Promise<string> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
  return data.user.id;
}

export async function createFixture(): Promise<Fixture> {
  assertTestDatabase();
  const admin = createSupabaseAdminClient();
  const tag = randomUUID().slice(0, 8);

  const creatorId = await createUser(`criador-${tag}@teste.vippin`);
  const memberId = await createUser(`membro-${tag}@teste.vippin`);

  const must = (error: { message: string } | null, what: string) => {
    if (error) throw new Error(`${what}: ${error.message}`);
  };

  must(
    (
      await admin.from("profiles").upsert(
        {
          id: creatorId,
          email: `criador-${tag}@teste.vippin`,
          role: "creator",
          creator_name: `Criador ${tag}`,
          slug: `criadorteste${tag}`,
          name: "Criador Teste da Silva",
          birth_date: "1990-01-01",
          pix_key: "123.456.789-09",
          pix_key_type: "cpf",
        },
        { onConflict: "id" }
      )
    ).error,
    "perfil do criador"
  );
  must(
    (
      await admin.from("profiles").upsert(
        { id: memberId, email: `membro-${tag}@teste.vippin`, role: "consumer", consumer_name: "Membro Teste" },
        { onConflict: "id" }
      )
    ).error,
    "perfil do membro"
  );

  const { data: area, error: areaError } = await admin
    .from("member_areas")
    .insert({ creator_id: creatorId, name: `Clube ${tag}`, status: "active" })
    .select("id")
    .single();
  must(areaError, "área");
  const { data: plan, error: planError } = await admin
    .from("member_plans")
    .insert({ area_id: area!.id, name: "Plano Teste", price_cents: 1990, annual_price_cents: 19900 })
    .select("id")
    .single();
  must(planError, "plano");
  const { data: product, error: productError } = await admin
    .from("member_plan_products")
    .insert({ plan_id: plan!.id, interval: "month", price_cents: 1990, abacate_product_id: `prod_teste_${tag}` })
    .select("id")
    .single();
  must(productError, "produto");

  const rowFields = {
    area_id: area!.id,
    plan_id: plan!.id,
    product_id: product!.id,
    user_id: memberId,
    creator_id: creatorId,
    interval: "month",
    amount_cents: 1990,
    status: "expirada",
  };
  const { data: rows, error: rowsError } = await admin
    .from("member_subscriptions")
    .insert([rowFields, rowFields])
    .select("id");
  must(rowsError, "assinaturas");

  return {
    creatorId,
    memberId,
    areaId: area!.id as string,
    planId: plan!.id as string,
    productId: product!.id as string,
    rowId: rows![0]!.id as string,
    otherRowId: rows![1]!.id as string,
    tag,
    async cleanup() {
      await admin.from("creator_payout_locks").delete().eq("creator_id", creatorId);
      // `recordings`/`recording_purchases` apontam para o perfil sem cascata.
      await admin.from("recording_purchases").delete().eq("creator_id", creatorId);
      await admin.from("recordings").delete().eq("creator_id", creatorId);
      for (const id of [memberId, creatorId]) {
        const { error } = await admin.auth.admin.deleteUser(id);
        if (error) console.error("[testes] não apagou o usuário de teste:", id, error.message);
      }
    },
  };
}
