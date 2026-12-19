import type { NextRequest } from "next/server";

import {
  findAreaMembershipIdByUser,
  memberAreaErrorResponse,
  removeAreaMember,
  requireOwnedArea,
  setAreaMemberMute,
} from "@/lib/member-area/members-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ModerationBody {
  userId?: unknown;
  action?: unknown;
  until?: unknown;
}

/**
 * Moderação a partir de um post: silenciar (`mute` + `until`), tirar o
 * silêncio (`unmute`) ou remover o membro (`remove`). Só o dono da área.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ areaId: string }> }
) {
  const { areaId } = await params;

  let body: ModerationBody;
  try {
    body = (await request.json()) as ModerationBody;
  } catch {
    return Response.json({ error: "Requisição inválida." }, { status: 400 });
  }

  const userId = typeof body.userId === "string" ? body.userId : "";
  if (!userId) return Response.json({ error: "Membro ausente." }, { status: 400 });

  try {
    const area = await requireOwnedArea();
    if (area.id !== areaId) {
      return Response.json({ error: "Área não encontrada." }, { status: 403 });
    }
    if (userId === area.creatorId) {
      return Response.json({ error: "Você não pode moderar a si mesmo." }, { status: 400 });
    }

    const membershipId = await findAreaMembershipIdByUser(area, userId);

    switch (body.action) {
      case "mute": {
        const until = typeof body.until === "string" ? new Date(body.until) : null;
        if (!until || Number.isNaN(until.getTime()) || until.getTime() <= Date.now()) {
          return Response.json({ error: "Escolha por quanto tempo." }, { status: 400 });
        }
        await setAreaMemberMute(area, membershipId, until);
        break;
      }
      case "unmute":
        await setAreaMemberMute(area, membershipId, null);
        break;
      case "remove":
        await removeAreaMember(area, membershipId);
        break;
      default:
        return Response.json({ error: "Ação inválida." }, { status: 400 });
    }

    return Response.json({ ok: true });
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
