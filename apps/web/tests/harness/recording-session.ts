import "./env.ts";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { assertTestDatabase } from "./fixtures.ts";

let session: ReturnType<typeof createClient> | undefined;

export async function createSupabaseServerClient() {
  return session ?? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}

// Login por link mágico gerado pelo admin: o projeto de teste não tem login
// por e-mail/senha ligado (só Google), e o verifyOtp funciona mesmo assim.
export async function login(id: string) {
  assertTestDatabase();
  const admin = createSupabaseAdminClient();
  const { data: user, error } = await admin.auth.admin.getUserById(id);
  if (error) throw error;
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email: user.user.email! });
  if (link.error) throw link.error;
  session = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const result = await session.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
  if (result.error) throw result.error;
  return session;
}

export const context = (id: string) => ({ params: Promise.resolve({ id }) });
export const request = (body = {}) => new Request("https://example.test", {
  method: "POST", body: JSON.stringify(body),
});
