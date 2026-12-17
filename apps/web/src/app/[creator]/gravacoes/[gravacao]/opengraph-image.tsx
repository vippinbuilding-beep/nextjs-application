import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";

import { parseCreatorSlug } from "@/lib/public-page-data";
import { getRecordingForViewer } from "@/lib/recordings/recordings-server";
import { formatBRL } from "@vippin/core/domain/money";

export const alt = "Gravação no Vippin";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

interface RecordingOpenGraphImageProps {
  params: Promise<{ creator: string; gravacao: string }>;
}

export default async function RecordingOpenGraphImage({
  params,
}: RecordingOpenGraphImageProps) {
  const { creator, gravacao } = await params;
  const result = await getRecordingForViewer(
    parseCreatorSlug(creator),
    decodeURIComponent(gravacao)
  );
  if (!result) notFound();

  const { publicRecording } = result;
  const priceLabel =
    publicRecording.forSale && publicRecording.priceCents != null
      ? formatBRL(publicRecording.priceCents)
      : "Exclusivo para membros";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#fafffa",
          backgroundImage:
            "radial-gradient(circle at 1px 1px, #00000014 1px, transparent 0)",
          backgroundSize: "24px 24px",
          padding: 80,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div
            style={{
              fontSize: 32,
              fontWeight: 600,
              color: "#4b4b4b",
            }}
          >
            {publicRecording.creatorName}
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              borderRadius: 999,
              background: "#ffe502",
              padding: "12px 28px",
              fontSize: 28,
              fontWeight: 600,
              color: "#16161d",
            }}
          >
            {priceLabel}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 20,
          }}
        >
          <div
            style={{
              fontSize: 64,
              fontWeight: 600,
              color: "#16161d",
              lineHeight: 1.1,
            }}
          >
            {publicRecording.title}
          </div>
          <div
            style={{
              fontSize: 28,
              fontWeight: 500,
              color: "#4b4b4b",
            }}
          >
            Gravação no Vippin
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
