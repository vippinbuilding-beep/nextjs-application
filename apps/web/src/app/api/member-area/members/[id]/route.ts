import type { NextRequest } from "next/server";

import {
  changeAreaMemberPlan,
  memberAreaErrorResponse,
  reactivateAreaMember,
  removeAreaMember,
  requireOwnedArea,
  setAreaMemberMute,
} from "@/lib/member-area/members-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

interface PatchBody {
  planId?: unknown;
  reactivate?: unknown;
  mutedUntil?: unknown;
}

/**
 * Troca o plano de um membro, devolve o acesso (`reactivate: true`) ou muda o
 * silêncio na comunidade (`mutedUntil`: data ISO, ou null para desfazer).
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params;

  let body: PatchBody;
  try {
    body = (await request.json()) as PatchBody;
  } catch {
    return Response.json({ error: "Requisição inválida." }, { status: 400 });
  }
  if ("mutedUntil" in body) {
    const until =
      typeof body.mutedUntil === "string" ? new Date(body.mutedUntil) : null;
    if (body.mutedUntil !== null && (!until || Number.isNaN(until.getTime()))) {
      return Response.json({ error: "Data inválida." }, { status: 400 });
    }
    try {
      const area = await requireOwnedArea();
      await setAreaMemberMute(area, id, until);
      return Response.json({ ok: true });
    } catch (error) {
      return memberAreaErrorResponse(error);
    }
  }

  const planId = typeof body.planId === "string" && body.planId ? body.planId : undefined;
  const reactivate = body.reactivate === true;
  if (!reactivate && !planId) {
    return Response.json({ error: "Escolha um plano." }, { status: 400 });
  }

  try {
    const area = await requireOwnedArea();
    if (reactivate) {
      await reactivateAreaMember(area, id, planId);
    } else {
      await changeAreaMemberPlan(area, id, planId!);
    }
    return Response.json({ ok: true });
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}

/** Remove o acesso do membro (status `cancelada`). */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  try {
    const area = await requireOwnedArea();
    await removeAreaMember(area, id);
    return Response.json({ ok: true });
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
