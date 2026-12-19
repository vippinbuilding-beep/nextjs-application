import { CalendarDays } from "lucide-react";
import Image from "next/image";

import type { MemberAreaPreview } from "@/lib/member-area/preview";
import { formatEventShortDay, formatEventTime } from "@/lib/member-events/format";
import { Section } from "@vippin/ui/page-shell";

import { PlanRestriction } from "./plan-restriction";

/** A página é renderizada no servidor (UTC): mostra o horário de Brasília. */
const TIME_ZONE = "America/Sao_Paulo";

/**
 * Próximos eventos (até 3, já filtrados pela função pública): capa, data,
 * título e plano. Sem descrição nem link da chamada. Sem eventos, some.
 */
export function EventsSection({ events }: { events: MemberAreaPreview["events"] }) {
  if (events.length === 0) return null;

  return (
    <Section title="Próximos eventos">
      <ul className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {events.map((event) => (
          <li key={event.id} className="flex flex-col gap-4">
            <span className="bg-secondary relative block aspect-video w-full overflow-hidden rounded-2xl">
              {event.hasCover ? (
                // A rota da capa serve a de evento futuro para qualquer um e
                // repassa os bytes: sem otimizador do Next.
                <Image
                  src={`/api/member-events/${event.id}/cover`}
                  alt=""
                  fill
                  sizes="(min-width: 1024px) 360px, (min-width: 640px) 50vw, 100vw"
                  unoptimized
                  className="object-cover"
                />
              ) : (
                <span className="text-muted-foreground absolute inset-0 flex items-center justify-center">
                  <CalendarDays className="size-8" aria-hidden />
                </span>
              )}
            </span>
            <div className="flex flex-col gap-1">
              <p className="text-muted-foreground text-sm">
                <time dateTime={event.startsAt.toISOString()}>
                  {formatEventShortDay(event.startsAt, TIME_ZONE)}, {formatEventTime(event.startsAt, TIME_ZONE)}
                </time>
              </p>
              <h3 className="text-lg font-semibold break-words">{event.title}</h3>
              <PlanRestriction planNames={event.planNames} />
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
