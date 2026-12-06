import type { NextRequest } from "next/server";

import {
  getCommunityPeople,
  requireCommunityAccess,
  searchCommunityPeople,
} from "@/lib/community/community-server";
import { memberAreaErrorResponse } from "@/lib/member-area/members-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Participantes da comunidade: `?ids=a,b` (autores dos posts) ou `?q=` (busca
 * do `@`). Só para quem participa da área.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ areaId: string }> }
) {
  const { areaId } = await params;
  const { searchParams } = request.nextUrl;

  try {
    const viewer = await requireCommunityAccess(areaId);

    const idsParam = searchParams.get("ids");
    if (idsParam !== null) {
      const ids = idsParam.split(",").filter((id) => UUID_PATTERN.test(id));
      const people = await getCommunityPeople(viewer, ids);
      return Response.json({ people });
    }

    const people = await searchCommunityPeople(viewer, searchParams.get("q") ?? "");
    return Response.json({ people });
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
