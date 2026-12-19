"use client";

import { ArrowLeft, CalendarPlus, ChevronDown, Film, Pencil, Video } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { EventPhaseBadge } from "@/components/member-events/event-phase-badge";
import { MemberEventCover } from "@/components/member-events/member-event-cover";
import { useNow } from "@/hooks/use-now";
import { googleCalendarUrl, outlookCalendarUrl } from "@/lib/member-events/calendar-links";
import {
  formatCountdown,
  formatDuration,
  formatEventDay,
  formatEventTime,
  formatEventTimeRange,
  viewerTimeZoneNote,
} from "@/lib/member-events/format";
import {
  getMemberEventPhase,
  isMemberEventJoinOpen,
  memberAgendaPath,
  memberEventEndsAt,
  memberEventJoinWindow,
  memberEventPath,
} from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";
import { memberRecordingPath } from "@/lib/recordings/format";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import type { Recording } from "@vippin/core/models/recording";
import { memberEventRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { Loading } from "@vippin/ui/loading";
import { Popover, PopoverContent, PopoverTrigger } from "@vippin/ui/popover";
import { popElement } from "@vippin/ui/lib/pop";

interface MemberEventViewProps {
  eventSlug: string;
}

type LinkState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; url: string | null }
  | { status: "error"; message: string };

/**
 * Página do evento para quem tem acesso. O link do Meet só é pedido à rota
 * quando a sala abre (15 min antes); o dono pede sempre, para conferir.
 */
export function MemberEventView({ eventSlug }: MemberEventViewProps) {
  const { areaId, creatorSlug, isOwner } = useCommunity();
  const [event, setEvent] = useState<MemberEvent | null | undefined>(undefined);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [link, setLink] = useState<LinkState>({ status: "idle" });
  const [zoneNote, setZoneNote] = useState<string | null>(null);
  const joinRef = useRef<HTMLAnchorElement>(null);
  /** A página abriu antes da sala: quando o link chegar, o botão ganha um pulo. */
  const loadedBeforeOpen = useRef(false);

  useEffect(() => {
    setZoneNote(viewerTimeZoneNote());
    let cancelled = false;
    memberEventRepository
      .getBySlug(areaId, eventSlug)
      .then((found) => {
        if (cancelled) return;
        loadedBeforeOpen.current = found ? !isMemberEventJoinOpen(found) : false;
        setEvent(found);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Não foi possível abrir o evento.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [areaId, eventSlug]);

  // A cada segundo só na última hora (contagem visível); antes, a cada 30 s.
  const closeToStart =
    event != null && Math.abs(event.startsAt.getTime() - Date.now()) < 60 * 60_000;
  const now = useNow(closeToStart ? 1000 : 30_000);

  const joinOpen = event ? isMemberEventJoinOpen(event, now) : false;
  const shouldFetchLink = event != null && event.status !== "cancelled" && (isOwner || joinOpen);

  const hasEnded = event != null && getMemberEventPhase(event, now) === "ended";
  const eventId = event?.id;

  useEffect(() => {
    if (!eventId || !hasEnded) return;
    let cancelled = false;
    recordingRepository
      .getPublishedByEvent(eventId)
      .then((found) => {
        if (!cancelled) setRecording(found);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [eventId, hasEnded]);

  const fetchLink = useCallback(async (eventId: string) => {
    setLink({ status: "loading" });
    try {
      const result = await memberEventRepository.getMeetLink(eventId);
      setLink({ status: "ready", url: result.url });
    } catch (err) {
      setLink({
        status: "error",
        message: err instanceof Error ? err.message : "Não foi possível buscar o link.",
      });
    }
  }, []);

  useEffect(() => {
    if (!event || !shouldFetchLink || link.status !== "idle") return;
    void fetchLink(event.id);
  }, [event, shouldFetchLink, link.status, fetchLink]);

  const joinUrl = link.status === "ready" ? link.url : null;
  useEffect(() => {
    if (joinUrl && loadedBeforeOpen.current && !isOwner) {
      loadedBeforeOpen.current = false;
      popElement(joinRef.current);
    }
  }, [joinUrl, isOwner]);

  if (loadError) {
    return (
      <EventFrame creatorSlug={creatorSlug}>
        <p className="text-destructive" role="alert">
          {loadError}
        </p>
      </EventFrame>
    );
  }

  if (event === undefined) {
    return (
      <EventFrame creatorSlug={creatorSlug}>
        <Loading className="text-muted-foreground size-6" />
      </EventFrame>
    );
  }

  if (event === null) {
    return (
      <EventFrame creatorSlug={creatorSlug}>
        <div className="flex flex-col items-start gap-3">
          <h1 className="text-2xl font-semibold">Evento não encontrado</h1>
          <p className="text-muted-foreground text-lg">
            Ele pode ter sido removido, ou é só para outro plano.
          </p>
        </div>
      </EventFrame>
    );
  }

  const phase = getMemberEventPhase(event, now);
  const endsAt = memberEventEndsAt(event);
  const { opensAt } = memberEventJoinWindow(event);

  return (
    <EventFrame creatorSlug={creatorSlug}>
      <article className="flex flex-col gap-10">
        <MemberEventCover
          eventId={event.id}
          coverPath={event.coverPath}
          className="rounded-3xl"
          priority
          alt=""
        />

        <header className="flex flex-col gap-4">
          <EventPhaseBadge phase={phase} />
          <h1 className="text-4xl font-semibold tracking-[-0.025em] break-words sm:text-5xl">
            {event.title}
          </h1>
          <div className="text-muted-foreground flex flex-col gap-1 text-lg">
            <time dateTime={event.startsAt.toISOString()} className="text-foreground">
              {formatEventDay(event.startsAt)}
            </time>
            <span>
              {formatEventTimeRange(event.startsAt, endsAt)} ({formatDuration(event.durationMinutes)})
            </span>
            {zoneNote && <span className="text-sm">{zoneNote}.</span>}
          </div>
        </header>

        <Card className="flex flex-col gap-5 px-6 py-6 sm:px-8">
          <JoinPanel
            event={event}
            phase={phase}
            now={now}
            opensAt={opensAt}
            isOwner={isOwner}
            link={link}
            joinRef={joinRef}
            onRetry={() => void fetchLink(event.id)}
            recording={recording}
            creatorSlug={creatorSlug}
          />
          {phase !== "cancelled" && phase !== "ended" && (
            <div className="flex flex-wrap gap-2">
              <AddToCalendarMenu event={event} creatorSlug={creatorSlug} />
              {isOwner && (
                <Button asChild variant="ghost">
                  <Link href={`/painel/membros/eventos/${event.id}`}>
                    <Pencil className="size-4" />
                    Editar evento
                  </Link>
                </Button>
              )}
            </div>
          )}
        </Card>

        {event.description && (
          <section className="flex flex-col gap-3">
            <h2 className="text-xl font-semibold">Sobre o evento</h2>
            <p className="max-w-[65ch] text-lg whitespace-pre-line break-words">
              {event.description}
            </p>
          </section>
        )}
      </article>
    </EventFrame>
  );
}

function EventFrame({ creatorSlug, children }: { creatorSlug: string; children: React.ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 py-6 sm:px-8 sm:py-8">
        <Button asChild variant="ghost" className="-ml-3 w-fit">
          <Link href={memberAgendaPath(creatorSlug)}>
            <ArrowLeft className="size-4" />
            Agenda
          </Link>
        </Button>
        {children}
      </div>
    </div>
  );
}

function JoinPanel({
  event,
  phase,
  now,
  opensAt,
  isOwner,
  link,
  joinRef,
  onRetry,
  recording,
  creatorSlug,
}: {
  event: MemberEvent;
  phase: ReturnType<typeof getMemberEventPhase>;
  now: Date;
  opensAt: Date;
  isOwner: boolean;
  link: LinkState;
  joinRef: React.RefObject<HTMLAnchorElement | null>;
  onRetry: () => void;
  recording: Recording | null;
  creatorSlug: string;
}) {
  if (phase === "cancelled") {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-lg font-semibold">Este evento foi cancelado</p>
        <p className="text-muted-foreground">Fique de olho na agenda para os próximos.</p>
      </div>
    );
  }

  const joinOpen = isMemberEventJoinOpen(event, now);
  if (phase === "ended" && recording) {
    return (
      <div className="flex flex-col items-start gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-lg font-semibold">Vídeo disponível</p>
          <p className="text-muted-foreground">
            Este encontro já aconteceu, mas você pode assistir ao vídeo completo.
          </p>
        </div>
        <Button asChild size="lg">
          <Link href={memberRecordingPath(creatorSlug, recording.slug)}>
            <Film className="size-4" />
            Assistir vídeo
          </Link>
        </Button>
      </div>
    );
  }

  if (phase === "ended" && !joinOpen && !isOwner) {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-lg font-semibold">Este evento já aconteceu</p>
        <p className="text-muted-foreground">
          Se tiver vídeo, ele aparece aqui quando o criador publicar.
        </p>
      </div>
    );
  }

  const heading =
    phase === "live"
      ? "Está acontecendo agora"
      : phase === "ended"
        ? "O horário previsto já passou"
        : `Começa ${formatCountdown(event.startsAt, now)}`;

  let action: React.ReactNode;
  let hint: React.ReactNode = null;

  if (!isOwner && !joinOpen) {
    action = (
      <Button size="lg" disabled>
        <Video className="size-4" />
        Entrar no Meet
      </Button>
    );
    hint = `O link libera 15 minutos antes, às ${formatEventTime(opensAt)}.`;
  } else if (link.status === "error") {
    action = (
      <Button size="lg" variant="outline" onClick={onRetry}>
        Tentar de novo
      </Button>
    );
    hint = <span className="text-destructive">{link.message}</span>;
  } else if (link.status !== "ready") {
    action = (
      <Button size="lg" disabled>
        <Loading className="size-4" />
        Buscando o link
      </Button>
    );
  } else if (!link.url) {
    action = (
      <Button size="lg" disabled>
        <Video className="size-4" />
        Entrar no Meet
      </Button>
    );
    hint = isOwner
      ? "Você ainda não colocou o link do Meet. Edite o evento para adicionar."
      : "O criador ainda não colocou o link da chamada. Tente de novo em instantes.";
  } else {
    action = (
      <Button asChild size="lg">
        <a ref={joinRef} href={link.url} target="_blank" rel="noopener noreferrer">
          <Video className="size-4" />
          Entrar no Meet
        </a>
      </Button>
    );
    if (isOwner && !joinOpen) {
      hint = "Você vê o link sempre. Seus membros, só a partir de 15 minutos antes.";
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-lg font-semibold">{heading}</p>
      <div className="flex flex-col items-start gap-2">
        {action}
        {hint && <p className="text-muted-foreground text-sm">{hint}</p>}
      </div>
    </div>
  );
}

function AddToCalendarMenu({ event, creatorSlug }: { event: MemberEvent; creatorSlug: string }) {
  const { areaName } = useCommunity();
  const [open, setOpen] = useState(false);
  const pageUrl =
    typeof window === "undefined"
      ? memberEventPath(creatorSlug, event.slug)
      : new URL(memberEventPath(creatorSlug, event.slug), window.location.origin).toString();
  const input = { event, areaName, pageUrl };

  const options = [
    { label: "Google Agenda", href: googleCalendarUrl(input), external: true },
    { label: "Outlook", href: outlookCalendarUrl(input), external: true },
    // Sem `download`: no iPhone/Mac o Safari abre "Adicionar ao Calendário" direto.
    { label: "Apple / outro calendário", href: `/api/member-events/${event.id}/ics`, external: false },
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <CalendarPlus className="size-4" />
          Adicionar à agenda
          <ChevronDown className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex min-w-56 flex-col gap-1">
        {options.map((option) => (
          <Button key={option.label} asChild variant="ghost" className="justify-start">
            <a
              href={option.href}
              {...(option.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              onClick={() => setOpen(false)}
            >
              {option.label}
            </a>
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
