"use client";

import { ArrowLeft, CalendarDays, ExternalLink, Lock, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { CreatorModuleHeader } from "@/components/creator/creator-module-header";
import { EventPhaseBadge } from "@/components/member-events/event-phase-badge";
import { MemberEventCover } from "@/components/member-events/member-event-cover";
import { MemberEventForm } from "@/components/member-events/member-event-form";
import { useAuth } from "@/components/providers/auth-provider";
import { formatEventShortDay, formatEventTime } from "@/lib/member-events/format";
import { toast } from "@/lib/toast";
import {
  getMemberEventPhase,
  memberAgendaPath,
  memberEventPath,
} from "@vippin/core/domain/member-event";
import type { MemberArea, MemberPlan } from "@vippin/core/models/member-area";
import type { MemberEvent } from "@vippin/core/models/member-event";
import {
  memberAreaRepository,
  memberEventRepository,
} from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@vippin/ui/dialog";
import { cn } from "@vippin/ui/lib/utils";
import { Loading } from "@vippin/ui/loading";
import { Section } from "@vippin/ui/page-shell";
import { ScreenLoading } from "@vippin/ui/screen-loading";

type PanelMode = { kind: "list" } | { kind: "new" } | { kind: "edit"; eventId: string };

interface CreatorEventsPanelProps {
  mode: PanelMode;
}

/** Eventos da área no painel: lista (`/painel/membros/eventos`), novo e editar. */
export function CreatorEventsPanel({ mode }: CreatorEventsPanelProps) {
  const { user } = useAuth();
  const creatorId = user?.id;
  const [area, setArea] = useState<MemberArea | null | undefined>(undefined);
  const [plans, setPlans] = useState<MemberPlan[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!creatorId) return;
    let cancelled = false;
    (async () => {
      try {
        const found = await memberAreaRepository.getByCreator(creatorId);
        const foundPlans = found ? await memberAreaRepository.listPlans(found.id) : [];
        if (cancelled) return;
        setPlans(foundPlans);
        setArea(found);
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
        <CreatorModuleHeader title="Eventos" />
        <div className="flex max-w-xl flex-col items-start gap-4">
          <p className="text-muted-foreground text-lg">
            Os eventos ficam dentro da área de membros. Crie a sua primeiro.
          </p>
          <Button asChild>
            <Link href="/painel/membros">Criar área de membros</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (mode.kind === "list") {
    return <EventsList area={area} plans={plans} creatorSlug={user.slug ?? null} />;
  }

  return (
    <EventEditor
      key={mode.kind === "edit" ? mode.eventId : "new"}
      area={area}
      plans={plans}
      eventId={mode.kind === "edit" ? mode.eventId : null}
      creatorSlug={user.slug ?? null}
    />
  );
}

function BackToEvents() {
  return (
    <Button asChild variant="ghost" className="-ml-3 w-fit">
      <Link href="/painel/membros/eventos">
        <ArrowLeft className="size-4" />
        Eventos
      </Link>
    </Button>
  );
}

function EventEditor({
  area,
  plans,
  eventId,
  creatorSlug,
}: {
  area: MemberArea;
  plans: MemberPlan[];
  eventId: string | null;
  creatorSlug: string | null;
}) {
  const [state, setState] = useState<
    { status: "loading" } | { status: "missing" } | { status: "ready"; event: MemberEvent | null; meetUrl: string | null }
  >(eventId ? { status: "loading" } : { status: "ready", event: null, meetUrl: null });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!eventId) return;
    let cancelled = false;
    (async () => {
      try {
        const [event, meetUrl] = await Promise.all([
          memberEventRepository.getById(eventId),
          memberEventRepository.getMeetUrlForOwner(eventId),
        ]);
        if (cancelled) return;
        setState(
          event && event.areaId === area.id
            ? { status: "ready", event, meetUrl }
            : { status: "missing" }
        );
      } catch {
        if (!cancelled) setState({ status: "missing" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId, area.id]);

  if (state.status === "loading") return <ScreenLoading />;
  if (state.status === "missing") {
    return (
      <div className="flex flex-col gap-6">
        <BackToEvents />
        <CreatorModuleHeader title="Evento não encontrado" />
      </div>
    );
  }

  const { event, meetUrl } = state;
  const phase = event ? getMemberEventPhase(event) : null;
  const canCancel = event && phase !== "cancelled" && phase !== "ended";

  async function confirmCancel() {
    if (!event) return;
    setCancelling(true);
    try {
      await memberEventRepository.cancel(event.id);
      setState({ status: "ready", event: { ...event, status: "cancelled" }, meetUrl });
      setCancelOpen(false);
      toast.success("Evento cancelado. Seus membros foram avisados.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível cancelar o evento.");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-4">
        <BackToEvents />
        <CreatorModuleHeader
          title={event ? event.title : "Novo evento"}
          description={
            event
              ? phase === "cancelled"
                ? "Este evento foi cancelado. Para remarcar, crie um novo."
                : "Mudou o horário? Os lembretes passam a valer para o horário novo."
              : "Quem participa recebe um aviso assim que você agendar, e lembretes 24 horas e 15 minutos antes."
          }
        >
          {event && (
            <div className="flex flex-wrap gap-2">
              {creatorSlug && (
                <Button asChild variant="outline">
                  <Link href={memberEventPath(creatorSlug, event.slug)}>
                    <ExternalLink className="size-4" />
                    Ver como membro
                  </Link>
                </Button>
              )}
              {canCancel && (
                <Button variant="outline" onClick={() => setCancelOpen(true)}>
                  Cancelar evento
                </Button>
              )}
            </div>
          )}
        </CreatorModuleHeader>
      </div>

      {phase === "cancelled" ? null : (
        <MemberEventForm areaId={area.id} plans={plans} event={event} meetUrl={meetUrl} />
      )}

      {event && (
        <Dialog open={cancelOpen} onOpenChange={(open) => !cancelling && setCancelOpen(open)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Cancelar “{event.title}”?</DialogTitle>
              <DialogDescription>
                Quem participa recebe um aviso. O evento continua na agenda como cancelado e não
                dá para reativar.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setCancelOpen(false)} disabled={cancelling}>
                Voltar
              </Button>
              <Button
                variant="destructive"
                onClick={() => void confirmCancel()}
                disabled={cancelling}
              >
                Cancelar evento
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function EventsList({
  area,
  plans,
  creatorSlug,
}: {
  area: MemberArea;
  plans: MemberPlan[];
  creatorSlug: string | null;
}) {
  const [upcoming, setUpcoming] = useState<MemberEvent[] | null>(null);
  const [past, setPast] = useState<MemberEvent[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [next, previous] = await Promise.all([
        memberEventRepository.listUpcoming(area.id),
        memberEventRepository.listPast(area.id),
      ]);
      setUpcoming(next);
      setPast(previous);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Não foi possível carregar os eventos.");
    }
  }, [area.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const planName = (id: string) => plans.find((plan) => plan.id === id)?.name ?? "Plano";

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
          title="Eventos"
          description="Encontros ao vivo pelo Google Meet. O link só aparece para quem participa, a partir de 15 minutos antes."
        >
          <div className="flex flex-wrap gap-2">
            {creatorSlug && (
              <Button asChild variant="outline">
                <Link href={memberAgendaPath(creatorSlug)}>
                  <CalendarDays className="size-4" />
                  Ver agenda
                </Link>
              </Button>
            )}
            <Button asChild>
              <Link href="/painel/membros/eventos/novo">
                <Plus className="size-4" />
                Novo evento
              </Link>
            </Button>
          </div>
        </CreatorModuleHeader>
      </div>

      {area.status !== "active" && (
        <p className="text-muted-foreground -mt-8 max-w-[60ch]">
          Sua área está em rascunho: os membros só veem os eventos (e recebem avisos) depois que
          ela for publicada.
        </p>
      )}

      {loadError ? (
        <p className="text-destructive" role="alert">
          {loadError}
        </p>
      ) : upcoming === null ? (
        <Loading className="text-muted-foreground size-6" />
      ) : (
        <>
          <Section title="Próximos">
            {upcoming.length === 0 ? (
              <p className="text-muted-foreground text-lg">
                Nenhum evento marcado. Agende o primeiro.
              </p>
            ) : (
              <OwnerEventList events={upcoming} planName={planName} />
            )}
          </Section>
          {past.length > 0 && (
            <Section title="Anteriores">
              <OwnerEventList events={past} planName={planName} />
            </Section>
          )}
        </>
      )}
    </div>
  );
}

function OwnerEventList({
  events,
  planName,
}: {
  events: MemberEvent[];
  planName: (id: string) => string;
}) {
  return (
    <ul className="flex flex-col divide-y divide-border">
      {events.map((event) => {
        const phase = getMemberEventPhase(event);
        return (
          <li key={event.id} className="flex items-center gap-4 py-4 sm:gap-5">
            <MemberEventCover
              eventId={event.id}
              coverPath={event.coverPath}
              className="w-24 shrink-0 rounded-xl sm:w-32"
              sizes="128px"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="text-muted-foreground text-sm">
                {formatEventShortDay(event.startsAt)}, {formatEventTime(event.startsAt)}
              </p>
              <p
                className={cn(
                  "truncate font-semibold",
                  phase === "cancelled" && "text-muted-foreground line-through"
                )}
              >
                {event.title}
              </p>
              {event.planIds && (
                <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
                  <Lock className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{event.planIds.map(planName).join(", ")}</span>
                </p>
              )}
              <EventPhaseBadge phase={phase} className="mt-1 px-2.5 py-0.5 text-xs" />
            </div>
            <Button asChild variant="ghost" size="icon" className="size-10 shrink-0">
              <Link href={`/painel/membros/eventos/${event.id}`} aria-label={`Editar ${event.title}`}>
                <Pencil className="size-4" />
              </Link>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
