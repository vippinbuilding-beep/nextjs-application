// Links "Adicionar à agenda" (Google / Outlook), sem banco.
import { test } from "node:test";
import assert from "node:assert/strict";

const { googleCalendarUrl, outlookCalendarUrl } = await import(
  "@/lib/member-events/calendar-links"
);

const event = {
  id: "ev1",
  areaId: "a",
  slug: "live-de-natal",
  title: "Live de Natal & perguntas",
  description: "Traga suas dúvidas",
  startsAt: new Date("2026-12-20T22:00:00Z"),
  durationMinutes: 90,
  status: "scheduled",
  updatedAt: new Date("2026-12-01T00:00:00Z"),
} as never;

const input = { event, areaName: "Clube VIP", pageUrl: "https://vippin.test/c/x/eventos/live" };

test("Google: template com datas em UTC e a página do evento na descrição", () => {
  const url = new URL(googleCalendarUrl(input));
  assert.equal(url.origin + url.pathname, "https://calendar.google.com/calendar/render");
  assert.equal(url.searchParams.get("action"), "TEMPLATE");
  assert.equal(url.searchParams.get("text"), "Live de Natal & perguntas");
  assert.equal(url.searchParams.get("dates"), "20261220T220000Z/20261220T233000Z");
  assert.equal(url.searchParams.get("location"), "Clube VIP");
  const details = url.searchParams.get("details") ?? "";
  assert.match(details, /Traga suas dúvidas/);
  assert.match(details, /https:\/\/vippin\.test\/c\/x\/eventos\/live/);
});

test("Outlook: deeplink de compose com início e fim ISO", () => {
  const url = new URL(outlookCalendarUrl(input));
  assert.equal(url.origin + url.pathname, "https://outlook.live.com/calendar/0/deeplink/compose");
  assert.equal(url.searchParams.get("subject"), "Live de Natal & perguntas");
  assert.equal(url.searchParams.get("startdt"), "2026-12-20T22:00:00.000Z");
  assert.equal(url.searchParams.get("enddt"), "2026-12-20T23:30:00.000Z");
  assert.match(url.searchParams.get("body") ?? "", /vippin\.test/);
});
