// E-mails da agenda: regras contra spam, texto e link de descadastro (sem banco).
import { test } from "node:test";
import assert from "node:assert/strict";

const { planEventEmails } = await import("@/lib/member-events/event-email-plan");
const { buildEventEmailContent, eventEmailDedupeKey, formatEmailWhen } = await import(
  "@/lib/member-events/event-email-content"
);
const { agendaUnsubscribeParams, verifyAgendaUnsubscribe } = await import("@/lib/email/agenda-unsubscribe");
const { renderEmail } = await import("@/lib/email/layout");

const NOW = new Date("2026-12-19T12:00:00Z");
const MIN = 60_000;
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * MIN);
const inMin = (minutes: number) => new Date(NOW.getTime() + minutes * MIN);

const USER = "11111111-1111-4111-8111-111111111111";
const AREA = "22222222-2222-4222-8222-222222222222";

type Ev = Parameters<typeof planEventEmails>[1]["events"] extends Map<string, infer E> ? E : never;

function ev(id: string, extra: Partial<Ev> = {}): Ev {
  return {
    id,
    areaId: AREA,
    slug: id,
    title: `Evento ${id}`,
    description: "Traga suas dúvidas",
    startsAt: inMin(3 * 24 * 60),
    durationMinutes: 60,
    status: "scheduled",
    updatedAt: ago(30),
    ...extra,
  };
}

let seq = 0;
function n(type: string, eventId: string | null, extra: Record<string, unknown> = {}, minutesAgo = 20) {
  seq += 1;
  return {
    id: `n${seq}`,
    userId: USER,
    type: type as never,
    createdAt: ago(minutesAgo),
    body: "Aula gravada",
    href: "/@ana/membros/videos/aula",
    metadata: { areaId: AREA, ...(eventId ? { eventId } : {}), ...extra },
  };
}

function plan(list: ReturnType<typeof n>[], events: Ev[], opts: { optedOut?: string[]; recent?: string[] } = {}) {
  return planEventEmails(list, {
    events: new Map(events.map((e) => [e.id, e])),
    optedOut: new Set(opts.optedOut ?? []),
    recentlyEmailed: new Set(opts.recent ?? []),
    now: NOW,
  });
}

test("evento novo: um e-mail quando o criador parou de editar", () => {
  const created = n("event_created", "e1");
  const result = plan([created], [ev("e1")]);
  assert.equal(result.emails.length, 1);
  assert.equal(result.emails[0]!.kind, "created");
  assert.deepEqual(result.emails[0]!.notificationIds, [created.id]);
});

test("ainda editando há menos de 10 min: espera (nem manda nem descarta)", () => {
  const result = plan([n("event_created", "e1")], [ev("e1", { updatedAt: ago(3) })]);
  assert.deepEqual(result, { emails: [], skip: [] });
});

test("editando, mas começa em menos de 2 h: não espera", () => {
  const result = plan([n("event_created", "e1")], [ev("e1", { updatedAt: ago(1), startsAt: inMin(90) })]);
  assert.equal(result.emails.length, 1);
});

test("criado e cancelado antes do e-mail: nenhum e-mail", () => {
  const list = [n("event_created", "e1"), n("event_cancelled", "e1")];
  const result = plan(list, [ev("e1", { status: "cancelled" })]);
  assert.equal(result.emails.length, 0);
  assert.equal(result.skip.length, 2);
});

test("criado e remarcado: um e-mail só, de evento novo", () => {
  const list = [
    n("event_created", "e1", {}, 30),
    n("event_rescheduled", "e1", { oldStartsAt: inMin(100).toISOString(), oldDurationMinutes: 60 }, 25),
  ];
  const result = plan(list, [ev("e1")]);
  assert.equal(result.emails.length, 1);
  assert.equal(result.emails[0]!.kind, "created");
  assert.equal(result.emails[0]!.notificationIds.length, 2);
});

test("vários eventos novos da mesma área: um e-mail com a lista, em ordem de data", () => {
  const list = [n("event_created", "late"), n("event_created", "soon")];
  const result = plan(list, [ev("late", { startsAt: inMin(5000) }), ev("soon", { startsAt: inMin(4000) })]);
  assert.equal(result.emails.length, 1);
  const email = result.emails[0]!;
  assert.equal(email.kind, "created");
  assert.deepEqual(email.kind === "created" && email.eventIds, ["soon", "late"]);
});

test("remarcado e voltou ao horário de antes: nenhum e-mail", () => {
  const event = ev("e1");
  const list = [
    n("event_rescheduled", "e1", { oldStartsAt: event.startsAt.toISOString(), oldDurationMinutes: 60 }, 30),
    n("event_rescheduled", "e1", { oldStartsAt: inMin(9000).toISOString(), oldDurationMinutes: 60 }, 20),
  ];
  const result = plan(list, [event]);
  assert.equal(result.emails.length, 0);
  assert.equal(result.skip.length, 2);
});

test("remarcado várias vezes: um e-mail, com o horário mais antigo como 'antes'", () => {
  const original = inMin(2000);
  const list = [
    n("event_rescheduled", "e1", { oldStartsAt: original.toISOString(), oldDurationMinutes: 60 }, 30),
    n("event_rescheduled", "e1", { oldStartsAt: inMin(2500).toISOString(), oldDurationMinutes: 60 }, 20),
  ];
  const result = plan(list, [ev("e1")]);
  assert.equal(result.emails.length, 1);
  const email = result.emails[0]!;
  assert.equal(email.kind === "rescheduled" && email.oldStartsAt.getTime(), original.getTime());
});

test("cancelado: avisa quem já sabia do evento", () => {
  const result = plan([n("event_cancelled", "e1")], [ev("e1", { status: "cancelled" })]);
  assert.equal(result.emails[0]?.kind, "cancelled");
});

test("lembrete: não sai se recebeu e-mail do evento nas últimas 12 h", () => {
  const event = ev("e1", { startsAt: inMin(20 * 60) });
  assert.equal(plan([n("event_reminder_24h", "e1")], [event]).emails[0]?.kind, "reminder");
  const quiet = plan([n("event_reminder_24h", "e1")], [event], { recent: [`${USER}:e1`] });
  assert.equal(quiet.emails.length, 0);
  assert.equal(quiet.skip.length, 1);
});

test("lembrete: não sai faltando menos de 1 h", () => {
  const result = plan([n("event_reminder_24h", "e1")], [ev("e1", { startsAt: inMin(40) })]);
  assert.equal(result.emails.length, 0);
});

test("evento que já começou: nada sai", () => {
  const result = plan([n("event_created", "e1")], [ev("e1", { startsAt: ago(5), updatedAt: ago(60) })]);
  assert.equal(result.emails.length, 0);
  assert.equal(result.skip.length, 1);
});

test("quem desligou os e-mails da área não recebe nada", () => {
  const list = [n("event_created", "e1"), n("recording_published", null)];
  const result = plan(list, [ev("e1")], { optedOut: [`${USER}:${AREA}`] });
  assert.equal(result.emails.length, 0);
  assert.equal(result.skip.length, 2);
});

test("vídeos da mesma área: um e-mail com a lista", () => {
  const result = plan([n("recording_published", null), n("recording_published", null)], []);
  assert.equal(result.emails.length, 1);
  assert.equal(result.emails[0]!.kind, "videos");
});

test("conteúdo: horário de Brasília, links de agenda, sem link do Meet, rodapé de descadastro", () => {
  const event = ev("e1", { startsAt: new Date("2026-12-24T22:00:00Z"), slug: "live-natal" });
  const events = new Map([[event.id, event]]);
  const email = { kind: "created" as const, userId: USER, areaId: AREA, eventIds: [event.id], notificationIds: ["x"] };
  const content = buildEventEmailContent(email, {
    siteUrl: "https://vippin.test",
    areaName: "Clube",
    creatorSlug: "ana",
    events,
    unsubscribeUrl: "https://vippin.test/email/agenda?u=1",
  });
  assert.equal(formatEmailWhen(event.startsAt), "Quinta-feira, 24 de dezembro, às 19:00");
  assert.equal(content.cta?.url, "https://vippin.test/@ana/membros/agenda/live-natal");
  assert.deepEqual(content.links?.items.map((i) => i.label), ["Google Agenda", "Outlook", "Apple e outros"]);
  const rendered = renderEmail(content);
  assert.match(rendered.html, /calendar\.google\.com/);
  assert.match(rendered.text, /Parar de receber e-mails da agenda desta área: https:\/\/vippin\.test\/email\/agenda/);
  assert.doesNotMatch(rendered.html, /meet\.google\.com/);
});

test("dedupe: mesma decisão gera a mesma chave; horário novo gera outra", () => {
  const event = ev("e1");
  const email = { kind: "reminder" as const, userId: USER, areaId: AREA, eventId: "e1", notificationIds: ["a"] };
  const key = eventEmailDedupeKey(email, new Map([["e1", event]]));
  assert.equal(key, eventEmailDedupeKey({ ...email, notificationIds: ["b"] }, new Map([["e1", event]])));
  const moved = { ...event, startsAt: inMin(9999) };
  assert.notEqual(key, eventEmailDedupeKey(email, new Map([["e1", moved]])));
});

test("descadastro: token confere só para o mesmo usuário e área", () => {
  process.env.EMAIL_LINK_SECRET = "segredo-de-teste";
  const params = agendaUnsubscribeParams(USER, AREA)!;
  assert.deepEqual(verifyAgendaUnsubscribe(params), { userId: USER, areaId: AREA });
  assert.equal(verifyAgendaUnsubscribe({ ...params, a: USER }), null);
  assert.equal(verifyAgendaUnsubscribe({ ...params, t: params.t.slice(1) }), null);
  assert.equal(verifyAgendaUnsubscribe({ u: USER, a: AREA }), null);
});
