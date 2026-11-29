import type { NextRequest } from "next/server";

import { parseMemberIdentifier } from "@vippin/core/domain/member-area";
import {
  addAreaMember,
  listAreaMembers,
  memberAreaErrorResponse,
  requireOwnedArea,
} from "@/lib/member-area/members-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Membros da área do criador logado (todos os status). */
export async function GET() {
  try {
    const area = await requireOwnedArea();
    const members = await listAreaMembers(area.id);
    return Response.json({ members });
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}

interface AddMemberBody {
  identifier?: unknown;
  planId?: unknown;
}

/** Adiciona um membro por e-mail ou @ (adição manual do beta). */
export async function POST(request: NextRequest) {
  let body: AddMemberBody;
  try {
    body = (await request.json()) as AddMemberBody;
  } catch {
    return Response.json({ error: "Requisição inválida." }, { status: 400 });
  }

  const identifier =
    typeof body.identifier === "string" ? parseMemberIdentifier(body.identifier) : null;
  if (!identifier) {
    return Response.json(
      { error: "Informe um e-mail ou um @ válido." },
      { status: 400 }
    );
  }
  if (typeof body.planId !== "string" || !body.planId) {
    return Response.json({ error: "Escolha um plano." }, { status: 400 });
  }

  try {
    const area = await requireOwnedArea();
    const member = await addAreaMember(area, identifier, body.planId);
    return Response.json({ member }, { status: 201 });
  } catch (error) {
    return memberAreaErrorResponse(error);
  }
}
