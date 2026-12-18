import { getMemberEventPhase } from "@vippin/core/domain/member-event";
import type { MemberEvent } from "@vippin/core/models/member-event";

const SAO_PAULO = "America/Sao_Paulo";

export type EventHighlight = { event: MemberEvent; live: boolean } | null;

/** Primeiro evento não terminado/cancelado; `live` com o link liberado ou em andamento. */
export function nextEventHighlight(
  events: MemberEvent[],
  now: Date,
): EventHighlight {
  for (const event of events) {
    const phase = getMemberEventPhase(event, now);
    if (phase === "ended" || phase === "cancelled") continue;
    return { event, live: phase === "open" || phase === "live" };
  }
  return null;
}

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: SAO_PAULO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function saoPauloDay(date: Date): string {
  return dayFormat.format(date);
}

/** Separa o evento de hoje (aberto/ao vivo ou no mesmo dia em São Paulo) do resto. */
export function splitTodayEvent(
  events: MemberEvent[],
  now: Date,
): { today: MemberEvent | null; rest: MemberEvent[] } {
  const todayKey = saoPauloDay(now);
  const today =
    events.find((event) => {
      const phase = getMemberEventPhase(event, now);
      if (phase === "ended" || phase === "cancelled") return false;
      return (
        phase === "open" ||
        phase === "live" ||
        saoPauloDay(event.startsAt) === todayKey
      );
    }) ?? null;
  return {
    today,
    rest: today ? events.filter((event) => event !== today) : events,
  };
}

/**
 * Button for a live that is open now: straight into the call when the link
 * is already here, otherwise to the event page, with a label that says where
 * it goes ("Ver a live"), never a vague "Entrar".
 */
export function liveJoinAction(
  eventPath: string,
  meetUrl: string | null
): { label: string; href: string; external: boolean } {
  return meetUrl
    ? { label: "Entrar na chamada", href: meetUrl, external: true }
    : { label: "Ver a live", href: eventPath, external: false };
}
