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
