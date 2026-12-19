import type { ListMediaResponse } from "@/lib/member-area/media-contract";
import { signMedia, withMediaOwner } from "@/lib/member-area/media-server";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMediaOwner((await params).id, async ({ items }) =>
    Response.json({ items: await signMedia(items) } satisfies ListMediaResponse)
  );
}
