import assert from "node:assert/strict";
import { test } from "node:test";

import { buildEventDateShortcuts, formatCompactDuration } from "@/lib/forms/event-shortcuts";

test("event date shortcuts on a weekday offer Hoje, Amanhã, and Sábado", () => {
  // Tuesday, Dec 15 2026 15:00 UTC (12:00 Brasília)
  const tuesday = new Date("2026-12-15T15:00:00Z");
  const shortcuts = buildEventDateShortcuts(tuesday);
  assert.deepEqual(
    shortcuts.map((s) => [s.label, s.value]),
    [
      ["Hoje", "2026-12-15"],
      ["Amanhã", "2026-12-16"],
      ["Sábado", "2026-12-19"],
    ],
  );
});

test("event date shortcuts on Friday offer Domingo instead of duplicating Saturday", () => {
  // Friday, Dec 18 2026 15:00 UTC (12:00 Brasília)
  const friday = new Date("2026-12-18T15:00:00Z");
  const shortcuts = buildEventDateShortcuts(friday);
  assert.deepEqual(
    shortcuts.map((s) => [s.label, s.value]),
    [
      ["Hoje", "2026-12-18"],
      ["Amanhã", "2026-12-19"],
      ["Domingo", "2026-12-20"],
    ],
  );
});

test("event date shortcuts on Saturday point Sábado to next week", () => {
  // Saturday, Dec 19 2026 15:00 UTC (12:00 Brasília)
  const saturday = new Date("2026-12-19T15:00:00Z");
  const shortcuts = buildEventDateShortcuts(saturday);
  assert.deepEqual(
    shortcuts.map((s) => [s.label, s.value]),
    [
      ["Hoje", "2026-12-19"],
      ["Amanhã", "2026-12-20"],
      ["Sábado", "2026-12-26"],
    ],
  );
});

test("compact duration labels stay concise for segmented pills", () => {
  assert.equal(formatCompactDuration(30), "30 min");
  assert.equal(formatCompactDuration(45), "45 min");
  assert.equal(formatCompactDuration(60), "1 h");
  assert.equal(formatCompactDuration(90), "1 h 30");
  assert.equal(formatCompactDuration(120), "2 h");
});

function shortcutPairs(now: Date) {
  return buildEventDateShortcuts(now).map((s) => [s.label, s.value]);
}

// O dia vira à meia-noite de Brasília (03:00 UTC), não à meia-noite UTC.
test("shortcuts follow Brasília midnight, not UTC midnight", () => {
  // Fri Dec 18 23:30 BRT = Sat 02:30 UTC.
  assert.deepEqual(shortcutPairs(new Date("2026-12-19T02:30:00Z")), [
    ["Hoje", "2026-12-18"],
    ["Amanhã", "2026-12-19"],
    ["Domingo", "2026-12-20"],
  ]);
  // Sat Dec 19 00:00 BRT exactly.
  assert.deepEqual(shortcutPairs(new Date("2026-12-19T03:00:00Z")), [
    ["Hoje", "2026-12-19"],
    ["Amanhã", "2026-12-20"],
    ["Sábado", "2026-12-26"],
  ]);
});

test("shortcuts on Sunday point to the coming Saturday", () => {
  assert.deepEqual(shortcutPairs(new Date("2026-12-20T15:00:00Z")), [
    ["Hoje", "2026-12-20"],
    ["Amanhã", "2026-12-21"],
    ["Sábado", "2026-12-26"],
  ]);
});

test("shortcuts cross the year on New Year's Eve in Brasília", () => {
  // Thu Dec 31 23:00 BRT = Jan 1 02:00 UTC.
  assert.deepEqual(shortcutPairs(new Date("2027-01-01T02:00:00Z")), [
    ["Hoje", "2026-12-31"],
    ["Amanhã", "2027-01-01"],
    ["Sábado", "2027-01-02"],
  ]);
});

test("the three shortcuts are always distinct, ordered and the weekend is Sat or Sun", () => {
  for (let day = 0; day < 7; day++) {
    for (const hourUtc of [0, 2, 3, 15, 23]) {
      const now = new Date(Date.UTC(2026, 11, 14 + day, hourUtc, 30));
      const [today, tomorrow, weekend] = buildEventDateShortcuts(now);
      assert.ok(today.value < tomorrow.value && tomorrow.value < weekend.value, now.toISOString());
      const weekday = new Date(`${weekend.value}T12:00:00Z`).getUTCDay();
      assert.equal(weekday, weekend.label === "Sábado" ? 6 : 0, now.toISOString());
    }
  }
});

test("compact duration: zero, quarter hours and long events", () => {
  assert.equal(formatCompactDuration(0), "0 min");
  assert.equal(formatCompactDuration(15), "15 min");
  assert.equal(formatCompactDuration(135), "2 h 15");
  assert.equal(formatCompactDuration(600), "10 h");
});
