"use client";

import { ArrowLeft, ExternalLink, Film, Pencil, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { CreatorModuleHeader } from "@/components/creator/creator-module-header";
import { useAuth } from "@/components/providers/auth-provider";
import { RecordingCover } from "@/components/recordings/recording-cover";
import { RecordingForm } from "@/components/recordings/recording-form";
import { hasPayoutDetails } from "@/lib/profile/payout-details";
import type {
  RecordingPublishRequest,
  RecordingPublishResponse,
} from "@/lib/recordings/api-contract";
import {
  RECORDING_STATUS_LABELS,
  formatRecordingDuration,
  memberRecordingsListPath,
  readRecordingApiError,
  recordingPublicPath,
} from "@/lib/recordings/format";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import { toast } from "@/lib/toast";
import { formatBRL } from "@vippin/core/domain/money";
import type { MemberArea } from "@vippin/core/models/member-area";
import type { MemberEvent } from "@vippin/core/models/member-event";
import type { Recording } from "@vippin/core/models/recording";
import {
  memberAreaRepository,
  memberEventRepository,
} from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { Loading } from "@vippin/ui/loading";
import { Section } from "@vippin/ui/page-shell";
import { ScreenLoading } from "@vippin/ui/screen-loading";

const RecordingUploader = dynamic(
  () =>
    import("@/components/recordings/recording-uploader").then((mod) => ({
      default: mod.RecordingUploader,
    })),
  {
    ssr: false,
    loading: () => (
      <div className="bg-muted/40 h-52 w-full animate-pulse rounded-3xl" aria-hidden />
    ),
  }
);

type PanelMode = { kind: "list" } | { kind: "new" } | { kind: "edit"; recordingId: string };

interface CreatorRecordingsPanelProps {
  mode: PanelMode;
}

/** Creator panel for member-area recordings: list, create, upload, edit and publish. */
export function CreatorRecordingsPanel({ mode }: CreatorRecordingsPanelProps) {
  const { user } = useAuth();
  const creatorId = user?.id;
  const [area, setArea] = useState<MemberArea | null | undefined>(undefined);
  const [events, setEvents] = useState<MemberEvent[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!creatorId) return;
    let cancelled = false;
    (async () => {
      try {
        const found = await memberAreaRepository.getByCreator(creatorId);
        if (cancelled) return;
        if (found) {
          const [upcoming, past] = await Promise.all([
            memberEventRepository.listUpcoming(found.id),
            memberEventRepository.listPast(found.id),
          ]);
          if (!cancelled) {
            setEvents([...past, ...upcoming]);
          }
        }
        if (!cancelled) setArea(found);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Não foi possível carregar a área.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [creatorId]);

  if (loadError) {
    return (
      <p className="text-destructive" role="alert">
        {loadError}
      </p>
    );
  }
  if (!user || area === undefined) return <ScreenLoading />;

  if (!area) {
    return (
      <div className="flex flex-col gap-10">
        <CreatorModuleHeader title="Gravações" />
        <div className="flex max-w-xl flex-col items-start gap-4">
          <p className="text-muted-foreground text-lg">
            As gravações ficam dentro da área de membros. Crie a sua primeiro.
          </p>
          <Button asChild>
            <Link href="/painel/membros">Criar área de membros</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (mode.kind === "list") {
    return <RecordingsList area={area} creatorSlug={user.slug ?? null} />;
  }

  return (
    <RecordingEditor
      key={mode.kind === "edit" ? mode.recordingId : "new"}
      area={area}
      events={events}
      hasPayoutDetails={hasPayoutDetails(user)}
      recordingId={mode.kind === "edit" ? mode.recordingId : null}
      creatorSlug={user.slug ?? null}
    />
  );
}

function BackToRecordings() {
  return (
    <Button asChild variant="ghost" className="-ml-3 w-fit">
      <Link href="/painel/membros/gravacoes">
        <ArrowLeft className="size-4" />
        Gravações
      </Link>
    </Button>
  );
}

function RecordingEditor({
  area,
  events,
  hasPayoutDetails: canSell,
  recordingId,
  creatorSlug,
}: {
  area: MemberArea;
  events: MemberEvent[];
  hasPayoutDetails: boolean;
  recordingId: string | null;
  creatorSlug: string | null;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "missing" }
    | { status: "ready"; recording: Recording | null }
  >(recordingId ? { status: "loading" } : { status: "ready", recording: null });
  const [publishBusy, setPublishBusy] = useState(false);

  useEffect(() => {
    if (!recordingId) return;
    let cancelled = false;
    (async () => {
      try {
        const recording = await recordingRepository.getById(recordingId);
        if (cancelled) return;
        setState(
          recording && recording.areaId === area.id
            ? { status: "ready", recording }
            : { status: "missing" }
        );
      } catch {
        if (!cancelled) setState({ status: "missing" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [recordingId, area.id]);

  if (state.status === "loading") return <ScreenLoading />;
  if (state.status === "missing") {
    return (
      <div className="flex flex-col gap-6">
        <BackToRecordings />
        <CreatorModuleHeader title="Gravação não encontrada" />
      </div>
    );
  }

  const { recording } = state;

  async function togglePublish() {
    if (!recording) return;
    setPublishBusy(true);
    try {
      const nextPublished = !recording.published;
      const body: RecordingPublishRequest = { published: nextPublished };
      const response = await fetch(`/api/recordings/${recording.id}/publish`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        throw new Error(
          await readRecordingApiError(response, "Não foi possível alterar a publicação.")
        );
      }
      const data = (await response.json()) as RecordingPublishResponse;
      setState({
        status: "ready",
        recording: {
          ...recording,
          published: data.published,
          publishedAt: data.publishedAt ? new Date(data.publishedAt) : undefined,
        },
      });
      toast.success(
        data.published
          ? "Gravação publicada. Seus membros foram avisados."
          : "Gravação voltou para rascunho."
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível alterar a publicação.");
    } finally {
      setPublishBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-4">
        <BackToRecordings />
        <CreatorModuleHeader
          title={recording ? recording.title : "Nova gravação"}
          description={
            recording
              ? recording.published
                ? "Publicada na área de membros. Você pode editar título, descrição e preço quando quiser."
                : recording.status === "ready"
                  ? "Rascunho pronto para publicar. Ao publicar, os membros recebem um aviso."
                  : "Envie o arquivo MP4 para liberar a publicação."
              : "Crie o rascunho com título e descrição; no próximo passo você envia o vídeo MP4."
          }
        >
          {recording && (
            <div className="flex flex-wrap gap-2">
              {recording.published && creatorSlug && (
                <Button asChild variant="outline">
                  <Link href={recordingPublicPath(creatorSlug, recording.slug)}>
                    <ExternalLink className="size-4" />
                    Ver página pública
                  </Link>
                </Button>
              )}
              {recording.status === "ready" && (
                <Button
                  variant={recording.published ? "outline" : "default"}
                  onClick={() => void togglePublish()}
                  disabled={publishBusy}
                >
                  {publishBusy
                    ? "Salvando..."
                    : recording.published
                      ? "Voltar para rascunho"
                      : "Publicar para os membros"}
                </Button>
              )}
            </div>
          )}
        </CreatorModuleHeader>
      </div>

      {recording && (
        <RecordingUploader
          recordingId={recording.id}
          status={recording.status}
          published={recording.published}
          sizeBytes={recording.sizeBytes}
          onCompleted={({ status, durationSeconds, sizeBytes }) => {
            setState({
              status: "ready",
              recording: {
                ...recording,
                status,
                durationSeconds: durationSeconds ?? recording.durationSeconds,
                sizeBytes,
              },
            });
          }}
        />
      )}

      <RecordingForm
        areaId={area.id}
        events={events}
        hasPayoutDetails={canSell}
        recording={recording}
        onSaved={(saved) => setState({ status: "ready", recording: saved })}
      />
    </div>
  );
}

function RecordingsList({
  area,
  creatorSlug,
}: {
  area: MemberArea;
  creatorSlug: string | null;
}) {
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRecordings(await recordingRepository.listByArea(area.id));
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Não foi possível carregar as gravações."
      );
    }
  }, [area.id]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-16">
      <div className="flex flex-col gap-4">
        <Button asChild variant="ghost" className="-ml-3 w-fit">
          <Link href="/painel/membros">
            <ArrowLeft className="size-4" />
            Área de membros
          </Link>
        </Button>
        <CreatorModuleHeader
          title="Gravações"
          description="Aulas e encontros gravados para os seus membros, com opção de venda avulsa por Pix."
        >
          <div className="flex flex-wrap gap-2">
            {creatorSlug && (
              <Button asChild variant="outline">
                <Link href={memberRecordingsListPath(creatorSlug)}>
                  <Film className="size-4" />
                  Ver como membro
                </Link>
              </Button>
            )}
            <Button asChild>
              <Link href="/painel/membros/gravacoes/novo">
                <Plus className="size-4" />
                Nova gravação
              </Link>
            </Button>
          </div>
        </CreatorModuleHeader>
      </div>

      {loadError ? (
        <p className="text-destructive" role="alert">
          {loadError}
        </p>
      ) : recordings === null ? (
        <Loading className="text-muted-foreground size-6" />
      ) : (
        <Section title="Suas gravações">
          {recordings.length === 0 ? (
            <p className="text-muted-foreground text-lg">
              Nenhuma gravação enviada ainda. Suba a primeira para os seus membros.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {recordings.map((recording) => {
                const duration = formatRecordingDuration(recording.durationSeconds);
                return (
                  <li key={recording.id} className="flex items-center gap-4 py-4 sm:gap-5">
                    <RecordingCover
                      recordingId={recording.id}
                      coverPath={recording.coverPath}
                      className="w-24 shrink-0 rounded-xl sm:w-32"
                      sizes="128px"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <p className="truncate font-semibold">{recording.title}</p>
                      <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                        <span>{RECORDING_STATUS_LABELS[recording.status]}</span>
                        <span>{recording.published ? "Publicada" : "Rascunho"}</span>
                        {recording.forSale && recording.priceCents != null && (
                          <span className="text-foreground font-medium">
                            {formatBRL(recording.priceCents)}
                          </span>
                        )}
                        {duration && <span>{duration}</span>}
                      </div>
                    </div>
                    <Button asChild variant="ghost" size="icon" className="size-10 shrink-0">
                      <Link
                        href={`/painel/membros/gravacoes/${recording.id}`}
                        aria-label={`Editar ${recording.title}`}
                      >
                        <Pencil className="size-4" />
                      </Link>
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}
