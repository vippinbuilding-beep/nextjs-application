import type { NextRequest } from "next/server";

import { memberAreaImageResponse } from "@/lib/member-area/area-image-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return memberAreaImageResponse(id, "banner");
}
