import "./env.ts";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";
import { assertTestDatabase } from "./fixtures.ts";

let session: ReturnType<typeof createClient> | undefined;

export async function createSupabaseServerClient() {
  return session ?? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}

export async function login(id: string) {
  assertTestDatabase();
  const password = crypto.randomUUID();
  const { data, error } = await createSupabaseAdminClient().auth.admin.updateUserById(id, { password });
  if (error) throw error;
  session = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const result = await session.auth.signInWithPassword({ email: data.user.email!, password });
  if (result.error) throw result.error;
  return session;
}

export const context = (id: string) => ({ params: Promise.resolve({ id }) });
export const request = (body = {}) => new Request("https://example.test", {
  method: "POST", body: JSON.stringify(body),
});
