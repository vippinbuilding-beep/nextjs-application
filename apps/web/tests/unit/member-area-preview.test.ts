// Regras públicas da apresentação da área de membros e da capa pública (sem banco).
import { test } from "node:test";
import assert from "node:assert/strict";

const { toMemberAreaPreview, lowestMonthlyCents } = await import("@/lib/member-area/preview");
const { canServePublicEventCover } = await import("@/lib/member-events/public-cover");

test("menor preço mensal entre os planos ativos", () => {
  assert.equal(lowestMonthlyCents([{ price_cents: 4990 }, { price_cents: 1990 }]), 1990);
  assert.equal(lowestMonthlyCents([]), null);
});

test("preview tolera null e lixo", () => {
  assert.equal(toMemberAreaPreview(null), null);
  assert.equal(toMemberAreaPreview(undefined), null);
  assert.equal(toMemberAreaPreview("x"), null);
  assert.deepEqual(toMemberAreaPreview({}), { channels: [], events: [] });
});

test("preview descarta evento com data inválida e mapeia canais", () => {
  const preview = toMemberAreaPreview({
    channels: [
      { name: "Avisos", description: null, postPolicy: "creator_only", planNames: ["Pro"] },
      { name: "Geral", description: "Papo", postPolicy: "members" },
    ],
    events: [
      { id: "a", title: "Ruim", startsAt: "x", durationMinutes: 60, hasCover: true, planNames: [] },
      {
        id: "b",
        title: "Bom",
        startsAt: "2027-01-10T20:00:00+00:00",
        durationMinutes: 90,
        hasCover: true,
        planNames: ["Pro"],
      },
    ],
  });
  assert.ok(preview);
  assert.equal(preview.channels.length, 2);
  assert.equal(preview.channels[0].description, undefined);
  assert.deepEqual(preview.channels[0].planNames, ["Pro"]);
  assert.equal(preview.channels[1].description, "Papo");
  assert.deepEqual(preview.channels[1].planNames, []);
  assert.equal(preview.events.length, 1);
  assert.equal(preview.events[0].id, "b");
  assert.equal(preview.events[0].startsAt.toISOString(), "2027-01-10T20:00:00.000Z");
  assert.equal(preview.events[0].hasCover, true);
});

// Bug a evitar: capa de evento cancelado/passado ou de área em rascunho ficar pública.
test("capa pública só de evento não terminado, agendado, com capa, de área ativa", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  const base = {
    status: "scheduled" as const,
    startsAt: new Date("2027-01-11T12:00:00Z"),
    durationMinutes: 60,
    areaStatus: "active",
    hasCover: true,
  };
  assert.equal(canServePublicEventCover(base, now), true);
  // em andamento
  assert.equal(
    canServePublicEventCover({ ...base, startsAt: new Date("2027-01-10T11:30:00Z") }, now),
    true
  );
  // terminado
  assert.equal(
    canServePublicEventCover({ ...base, startsAt: new Date("2027-01-10T10:00:00Z") }, now),
    false
  );
  assert.equal(canServePublicEventCover({ ...base, status: "cancelled" }, now), false);
  assert.equal(canServePublicEventCover({ ...base, areaStatus: "draft" }, now), false);
  assert.equal(canServePublicEventCover({ ...base, hasCover: false }, now), false);
});
