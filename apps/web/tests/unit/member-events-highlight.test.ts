// Destaque de evento: cartão da lateral e "hoje" da agenda (sem banco).
import { test } from "node:test";
import assert from "node:assert/strict";

const { liveJoinAction, nextEventHighlight, splitTodayEvent } =
  await import("@/lib/member-events/highlight");

// 9h em São Paulo (UTC-3).
const now = new Date("2026-12-17T12:00:00Z");
const at = (iso: string, extra: Record<string, unknown> = {}) => ({
  id: iso,
  areaId: "a",
  slug: iso,
  title: iso,
  startsAt: new Date(iso),
  durationMinutes: 60,
  status: "scheduled" as const,
  createdAt: now,
  updatedAt: now,
  ...extra,
});

test("sem eventos não há destaque", () => {
  assert.equal(nextEventHighlight([], now), null);
});

test("evento a 10 min está ao vivo (link liberado)", () => {
  const h = nextEventHighlight([at("2026-12-17T12:10:00Z")], now);
  assert.equal(h?.live, true);
});

test("evento a 2 h ainda não está ao vivo", () => {
  const h = nextEventHighlight([at("2026-12-17T14:00:00Z")], now);
  assert.equal(h?.live, false);
});

test("evento cancelado ou encerrado é pulado", () => {
  const cancelled = at("2026-12-17T12:10:00Z", { status: "cancelled" });
  const ended = at("2026-12-17T09:00:00Z");
  const next = at("2026-12-18T12:00:00Z");
  const h = nextEventHighlight([ended, cancelled, next], now);
  assert.equal(h?.event, next);
});

test("evento hoje às 23h (SP) é o de hoje", () => {
  const evening = at("2026-12-18T02:00:00Z");
  const r = splitTodayEvent([evening], now);
  assert.equal(r.today, evening);
  assert.deepEqual(r.rest, []);
});

test("amanhã 0h30 em SP (03h30 UTC) fica em rest", () => {
  const tomorrow = at("2026-12-18T03:30:00Z");
  const r = splitTodayEvent([tomorrow], now);
  assert.equal(r.today, null);
  assert.deepEqual(r.rest, [tomorrow]);
});

test("evento aberto (link liberado) é o de hoje mesmo à meia-noite", () => {
  // 02h50 UTC do dia 18 = 23h50 de SP do dia 17; evento às 03h30 UTC abre às 03h15.
  const late = new Date("2026-12-18T03:20:00Z");
  const e = at("2026-12-18T03:30:00Z");
  assert.equal(splitTodayEvent([e], late).today, e);
});

// Bug: during a live the button said "Entrar" but only opened the event page,
// one more click to reach the call; on the phone the live was hidden in the
// drawer. The strip and the card now share this button.
test("live button goes straight to the call, or says where it goes", () => {
  assert.deepEqual(liveJoinAction("/@sme/membros/agenda/live", "https://meet.google.com/abc-defg-hij"), {
    label: "Entrar na chamada",
    href: "https://meet.google.com/abc-defg-hij",
    external: true,
  });
  assert.deepEqual(liveJoinAction("/@sme/membros/agenda/live", null), {
    label: "Ver a live",
    href: "/@sme/membros/agenda/live",
    external: false,
  });
});
