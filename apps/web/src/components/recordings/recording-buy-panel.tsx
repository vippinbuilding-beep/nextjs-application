"use client";

import { ArrowRight, CheckCircle2, Lock, QrCode } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { CheckoutLogin } from "@/components/checkout/checkout-login";
import { PixPaymentPanel } from "@/components/checkout/pix-payment-panel";
import { useAuth } from "@/components/providers/auth-provider";
import { RecordingComments } from "@/components/recordings/recording-comments";
import { RecordingCover, getRecordingCoverUrl } from "@/components/recordings/recording-cover";
import { RecordingRating } from "@/components/recordings/recording-rating";
import { RecordingVideoPlayer } from "@/components/recordings/recording-video-player";
import { useRecordingPixCharge } from "@/components/recordings/use-recording-pix-charge";
import { toast } from "@/lib/toast";
import { memberAreaPublicPath } from "@vippin/core/domain/member-area";
import { formatBRL } from "@vippin/core/domain/money";
import type { PublicRecording, RecordingAccess } from "@vippin/core/models/recording";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { Loading } from "@vippin/ui/loading";

interface RecordingBuyPanelProps {
  publicRecording: PublicRecording;
  initialAccess: RecordingAccess;
}

/**
 * Interactive core of the public recording page.
 * - Viewers with access (`owner`, `member`, `buyer`) see the player, rating and comments.
 * - Viewers without access see the cover + single-screen Pix checkout Card (or a
 *   members-only notice when `forSale` is false).
 * - Paying switches directly to the player without reloading the page.
 */
export function RecordingBuyPanel({
  publicRecording,
  initialAccess,
}: RecordingBuyPanelProps) {
  const { user, loading: authLoading } = useAuth();
  const [access, setAccess] = useState<RecordingAccess>(initialAccess);
  const [justPaid, setJustPaid] = useState(false);

  const { phase, charge, error, copied, copy, start } = useRecordingPixCharge({
    recordingId: publicRecording.id,
    onPaid: () => {
      setJustPaid(true);
      setAccess("buyer");
      toast.success("Pagamento confirmado! Você já pode assistir.");
    },
  });

  const hasAccess = access !== "none";
  const isOwner = access === "owner";
  const poster = publicRecording.hasCover ? getRecordingCoverUrl(publicRecording.id) : null;
  const memberAreaHref = memberAreaPublicPath(publicRecording.creatorSlug);

  if (hasAccess) {
    return (
      <div className="flex flex-col gap-12">
        {justPaid && (
          <div
            role="status"
            className="bg-secondary flex items-center gap-3 rounded-2xl px-5 py-4 text-sm font-medium"
          >
            <CheckCircle2 className="text-foreground size-5 shrink-0" aria-hidden />
            <span>Pagamento confirmado! Sua gravação já está liberada.</span>
          </div>
        )}

        <RecordingVideoPlayer recordingId={publicRecording.id} poster={poster} />

        {publicRecording.description && (
          <section className="flex flex-col gap-3">
            <h2 className="text-xl font-semibold">Sobre a gravação</h2>
            <p className="max-w-[65ch] text-base leading-relaxed whitespace-pre-line break-words sm:text-lg">
              {publicRecording.description}
            </p>
          </section>
        )}

        <div className="flex flex-col gap-12 border-t border-border pt-10">
          <RecordingRating
            recordingId={publicRecording.id}
            isOwner={isOwner}
            initialSummary={
              publicRecording.ratingAverage != null
                ? {
                    average: publicRecording.ratingAverage,
                    count: publicRecording.ratingCount,
                  }
                : undefined
            }
          />
          <RecordingComments recordingId={publicRecording.id} isOwner={isOwner} />
        </div>
      </div>
    );
  }

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex flex-col gap-8">
        <RecordingCover
          recordingId={publicRecording.id}
          hasCover={publicRecording.hasCover}
          className="rounded-3xl"
          priority
        />

        {publicRecording.description && (
          <section className="flex flex-col gap-3">
            <h2 className="text-xl font-semibold">Sobre a gravação</h2>
            <p className="max-w-[65ch] text-base leading-relaxed whitespace-pre-line break-words sm:text-lg">
              {publicRecording.description}
            </p>
          </section>
        )}
      </div>

      <div className="flex flex-col gap-4 lg:sticky lg:top-8">
        <Card className="flex flex-col gap-6 p-6 sm:p-7">
          {!publicRecording.forSale || publicRecording.priceCents == null ? (
            <div className="flex flex-col items-start gap-4">
              <span className="bg-secondary text-secondary-foreground flex size-12 items-center justify-center rounded-2xl">
                <Lock className="size-5" aria-hidden />
              </span>
              <div className="flex flex-col gap-1.5">
                <h2 className="text-xl font-semibold">Esta gravação é só para membros</h2>
                <p className="text-muted-foreground text-sm leading-relaxed">
                  Assine a área de membros de {publicRecording.creatorName} para assistir a esta e
                  a todas as outras gravações.
                </p>
              </div>
              <Button asChild size="lg" className="w-full">
                <Link href={memberAreaHref}>Ver planos da área de membros</Link>
              </Button>
            </div>
          ) : phase === "awaiting" && charge ? (
            <PixPaymentPanel
              order={{
                orderId: charge.purchaseId,
                amountCents: charge.amountCents,
                brCode: charge.brCode,
                brCodeBase64: charge.brCodeBase64,
                expiresAt: charge.expiresAt,
              }}
              copied={copied}
              onCopy={() => void copy()}
              hideDevSimulate
            />
          ) : (
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-1">
                <p className="text-muted-foreground text-sm">Acesso vitalício à gravação</p>
                <p className="text-4xl font-semibold tracking-tight tabular-nums">
                  {formatBRL(publicRecording.priceCents)}
                </p>
              </div>

              {authLoading ? (
                <div className="bg-muted h-12 w-full animate-pulse rounded-full" aria-hidden />
              ) : !user ? (
                <CheckoutLogin message="Entre na sua conta para comprar esta gravação e assistir quando quiser." />
              ) : (
                <div className="flex flex-col gap-3">
                  <Button
                    type="button"
                    size="lg"
                    className="w-full"
                    disabled={phase === "creating"}
                    onClick={() => void start()}
                  >
                    {phase === "creating" ? (
                      <>
                        <Loading className="size-4" />
                        Gerando Pix...
                      </>
                    ) : (
                      <>
                        <QrCode className="size-4" />
                        Comprar com Pix
                      </>
                    )}
                  </Button>

                  {error && (
                    <p className="text-destructive text-sm" role="alert">
                      {error}
                    </p>
                  )}

                  <p className="text-muted-foreground text-center text-xs">
                    Liberação imediata assim que o Pix confirmar.
                  </p>
                </div>
              )}
            </div>
          )}
        </Card>

        {publicRecording.forSale && (
          <Link
            href={memberAreaHref}
            className="text-muted-foreground hover:text-foreground flex items-center justify-center gap-1.5 px-2 py-1 text-center text-sm transition-colors"
          >
            <span>Seja membro e veja todas as gravações</span>
            <ArrowRight className="size-3.5 shrink-0" aria-hidden />
          </Link>
        )}
      </div>
    </div>
  );
}
