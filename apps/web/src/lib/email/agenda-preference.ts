import "server-only";

import { createSupabaseAdminClient } from "@vippin/supabase/client/admin";

/** Liga/desliga os e-mails da agenda de uma área para um membro. */
export async function setAgendaEmails(userId: string, areaId: string, enabled: boolean): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("memberships")
    .update({ event_emails: enabled })
    .eq("user_id", userId)
    .eq("area_id", areaId)
    .select("id");
  if (error) {
    console.error("[agenda-emails] failed to update preference:", error.message);
    return false;
  }
  return (data ?? []).length > 0;
}

export async function readAgendaEmails(
  userId: string,
  areaId: string
): Promise<{ areaName: string; enabled: boolean } | null> {
  const admin = createSupabaseAdminClient();
  const [{ data: membership }, { data: area }] = await Promise.all([
    admin.from("memberships").select("event_emails").eq("user_id", userId).eq("area_id", areaId).maybeSingle(),
    admin.from("member_areas").select("name").eq("id", areaId).maybeSingle(),
  ]);
  if (!membership || !area) return null;
  return {
    areaName: (area as { name: string }).name,
    enabled: (membership as { event_emails: boolean }).event_emails !== false,
  };
}
