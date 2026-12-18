import type { NextRequest } from "next/server";

import { listCommunityMembers, requireCommunityAccess } from "@/lib/community/community-server";
import { memberAreaErrorResponse } from "@/lib/member-area/members-server";
import { parseMemberDirectoryOffset } from "@vippin/core/domain/community";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Aba "Membros" da área: `?offset=0&q=`. Só para quem participa da área
 * (dono ou membro ativo); devolve só dados públicos do perfil.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ areaId: string }> }
) {
  const { areaId } = await params;
  const { searchParams } = request.nextUrl;

  try {
    const viewer = await requireCommunityAccess(areaId);
    const page = await listCommunityMembers(viewer, {
      offset: parseMemberDirectoryOffset(searchParams.get("offset")),
      query: searchParams.get("q") ?? "",
    });
    return Response.json(page);
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
