"use client";

import { Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { RecordingCover } from "@/components/recordings/recording-cover";
import { recordingPublicPath } from "@/lib/recordings/format";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import type { PurchasedRecording } from "@vippin/core/models/recording";
import { Button } from "@vippin/ui/button";
import { Loading } from "@vippin/ui/loading";

/**
 * Lists standalone recordings bought by the current user in "Minhas compras".
 * Each item opens the public recording page, which renders the player directly.
 */
export function PurchasedRecordingsList() {
  const [items, setItems] = useState<PurchasedRecording[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    recordingRepository
      .listMyPurchases()
      .then((list) => {
        if (!cancelled) setItems(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Não foi possível carregar suas gravações."
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loadError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        {loadError}
      </p>
    );
  }

  if (items === null) {
    return <Loading className="text-muted-foreground size-6" />;
  }

  if (items.length === 0) {
    return (
      <p className="text-muted-foreground text-base">
        Você ainda não comprou nenhuma gravação avulsa.
      </p>
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border">
      {items.map((item) => (
        <li key={item.purchaseId} className="flex items-center gap-4 py-4 first:pt-0 last:pb-0">
          <RecordingCover
            recordingId={item.recordingId}
            hasCover={item.hasCover}
            className="w-24 shrink-0 rounded-xl sm:w-32"
            sizes="128px"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="truncate font-semibold">{item.title}</p>
            <p className="text-muted-foreground truncate text-sm">{item.creatorName}</p>
          </div>
          <Button asChild variant="outline" size="sm" className="shrink-0">
            <Link href={recordingPublicPath(item.creatorSlug, item.recordingSlug)}>
              <Play className="size-3.5" />
              Assistir
            </Link>
          </Button>
        </li>
      ))}
    </ul>
  );
}
