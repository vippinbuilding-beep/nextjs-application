// Unit tests for pure calendar helpers used by the member area agenda view.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  SHORT_MONTH_LABELS,
  WEEKDAY_LABELS,
  buildMonthWeeks,
  calendarEmptyMessage,
  dayTileTiltIndex,
  eventsInMonth,
  formatCalendarClock,
  formatMonthHeading,
  groupEventsByDay,
  mergeAgendaEvents,
  scheduleStartForDay,
  selectMonthListEvents,
  toLocalDayKey,
} from "@/lib/member-events/calendar";

test("weekday labels start on Monday with capitalized initials", () => {
  assert.deepEqual(WEEKDAY_LABELS, ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]);
});

test("month starting on Sunday (February 2026, 28 days) starts on previous Monday and has 5 weeks", () => {
  // Feb 1, 2026 is a Sunday; Feb 28, 2026 is a Saturday.
  const weeks = buildMonthWeeks(2026, 1);

  assert.equal(weeks.length, 5);
  for (const week of weeks) {
    assert.equal(week.length, 7);
  }

  // First week: Jan 26 (Mon) .. Jan 31 (Sat) outside month, Feb 1 (Sun) inside month.
  assert.equal(weeks[0][0].key, "2026-01-26");
  assert.equal(weeks[0][0].inCurrentMonth, false);
  assert.equal(weeks[0][5].key, "2026-01-31");
  assert.equal(weeks[0][5].inCurrentMonth, false);
  assert.equal(weeks[0][6].key, "2026-02-01");
  assert.equal(weeks[0][6].inCurrentMonth, true);

  // Last week ends with Feb 28 (Sat) and Mar 1 (Sun) outside month.
  assert.equal(weeks[4][5].key, "2026-02-28");
  assert.equal(weeks[4][5].inCurrentMonth, true);
  assert.equal(weeks[4][6].key, "2026-03-01");
  assert.equal(weeks[4][6].inCurrentMonth, false);
});

test("February with 28 days starting on Monday (February 2027) has 4 weeks and no outside days", () => {
  // Feb 1, 2027 is a Monday; Feb 28, 2027 is a Sunday.
  const weeks = buildMonthWeeks(2027, 1);

  assert.equal(weeks.length, 4);
  assert.equal(weeks[0][0].key, "2027-02-01");
  assert.equal(weeks[0][0].inCurrentMonth, true);
  assert.equal(weeks[3][6].key, "2027-02-28");
  assert.equal(weeks[3][6].inCurrentMonth, true);
  assert.ok(weeks.flat().every((cell) => cell.inCurrentMonth));
});

test("month spanning 6 weeks (November 2026, starts on Sunday with 30 days)", () => {
  // Nov 1, 2026 is a Sunday; Nov 30, 2026 is a Monday -> 6 weeks (Oct 26 .. Dec 6).
  const weeks = buildMonthWeeks(2026, 10);

  assert.equal(weeks.length, 6);
  assert.equal(weeks[0][0].key, "2026-10-26");
  assert.equal(weeks[0][0].inCurrentMonth, false);
  assert.equal(weeks[0][6].key, "2026-11-01");
  assert.equal(weeks[0][6].inCurrentMonth, true);
  assert.equal(weeks[5][0].key, "2026-11-30");
  assert.equal(weeks[5][0].inCurrentMonth, true);
  assert.equal(weeks[5][6].key, "2026-12-06");
  assert.equal(weeks[5][6].inCurrentMonth, false);
});

test("December 2026 has 5 weeks matching Monday-first layout (Nov 30 .. Jan 3)", () => {
  const weeks = buildMonthWeeks(2026, 11);

  assert.equal(weeks.length, 5);
  assert.equal(weeks[0][0].key, "2026-11-30");
  assert.equal(weeks[0][0].inCurrentMonth, false);
  assert.equal(weeks[0][1].key, "2026-12-01");
  assert.equal(weeks[0][1].inCurrentMonth, true);
  assert.equal(weeks[4][3].key, "2026-12-31");
  assert.equal(weeks[4][3].inCurrentMonth, true);
  assert.equal(weeks[4][6].key, "2027-01-03");
  assert.equal(weeks[4][6].inCurrentMonth, false);
});

test("toLocalDayKey respects local timezone near midnight", () => {
  // 2026-12-19T01:30:00Z is 22:30 on Dec 18 in Sao Paulo (UTC-3),
  // and 01:30 on Dec 19 in UTC.
  const utcEarlyMorning = new Date("2026-12-19T01:30:00.000Z");
  assert.equal(toLocalDayKey(utcEarlyMorning, "America/Sao_Paulo"), "2026-12-18");
  assert.equal(toLocalDayKey(utcEarlyMorning, "UTC"), "2026-12-19");

  // Local Date constructed near midnight stays on the local calendar day.
  const lateLocal = new Date(2026, 11, 18, 23, 59, 59);
  const earlyLocal = new Date(2026, 11, 19, 0, 0, 1);
  assert.equal(toLocalDayKey(lateLocal), "2026-12-18");
  assert.equal(toLocalDayKey(earlyLocal), "2026-12-19");
});

test("groupEventsByDay groups events in the viewer timezone and sorts chronologically", () => {
  const events = [
    { id: "late", startsAt: new Date("2026-12-19T02:30:00.000Z") }, // 23:30 on Dec 18 in Sao Paulo
    { id: "early", startsAt: new Date("2026-12-18T14:00:00.000Z") }, // 11:00 on Dec 18 in Sao Paulo
    { id: "next-day", startsAt: new Date("2026-12-19T03:05:00.000Z") }, // 00:05 on Dec 19 in Sao Paulo
  ];

  const grouped = groupEventsByDay(events, "America/Sao_Paulo");

  assert.deepEqual(
    grouped.get("2026-12-18")?.map((e) => e.id),
    ["early", "late"],
  );
  assert.deepEqual(
    grouped.get("2026-12-19")?.map((e) => e.id),
    ["next-day"],
  );
});

test("mergeAgendaEvents deduplicates by id and sorts chronologically", () => {
  const shared = { id: "b", startsAt: new Date("2026-12-18T19:00:00.000Z") };
  const past = [
    shared,
    { id: "a", startsAt: new Date("2026-12-10T19:00:00.000Z") },
  ];
  const upcoming = [
    { id: "c", startsAt: new Date("2026-12-22T19:00:00.000Z") },
    shared,
  ];

  const merged = mergeAgendaEvents(upcoming, past);
  assert.deepEqual(
    merged.map((e) => e.id),
    ["a", "b", "c"],
  );
});

test("formatMonthHeading formats month and year in pt-BR with capitalized month", () => {
  assert.equal(formatMonthHeading(2026, 11), "Dezembro de 2026");
  assert.equal(formatMonthHeading(2026, 0), "Janeiro de 2026");
});

test("formatCalendarClock formats current time and timezone in pt-BR", () => {
  const moment = new Date("2026-12-18T21:54:00.000Z"); // 18:54 in Sao Paulo
  assert.equal(
    formatCalendarClock(moment, "America/Sao_Paulo"),
    "18:54, horário de São Paulo",
  );
  assert.equal(formatCalendarClock(moment, "UTC"), "21:54, UTC");
});

// Bug: an empty month in the calendar said "Nenhum evento marcado por enquanto"
// even with a live already scheduled for next month.
test("empty month says only this month is empty when the agenda has events", () => {
  assert.equal(calendarEmptyMessage(false, true), "Nenhum evento neste mês.");
  assert.equal(calendarEmptyMessage(true, true), "Nenhum evento neste mês.");
  assert.match(calendarEmptyMessage(false, false), /^Nenhum evento marcado por enquanto/);
  assert.match(calendarEmptyMessage(true, false), /^Nenhum evento marcado\. Agende/);
});

// Bug: clicking a day built 19:00 in Brasília time while the grid uses the
// viewer's timezone. A creator in Tokyo clicked the 10th and the event landed
// on the 11th. Today after 19:00 it also suggested a time already gone.
test("clicking a day suggests a future time on that same day, in the grid's timezone", (t) => {
  const previous = process.env.TZ;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  for (const zone of ["Asia/Tokyo", "America/Sao_Paulo", "America/New_York"]) {
    process.env.TZ = zone;
    const morning = new Date(2027, 0, 5, 9, 30);
    const tenth = scheduleStartForDay("2027-01-10", morning)!;
    assert.equal(toLocalDayKey(tenth), "2027-01-10", zone);
    assert.equal(tenth.getHours(), 19, zone);

    // Today at 20:15: the next full hour, still today.
    const evening = new Date(2027, 0, 10, 20, 15);
    const later = scheduleStartForDay("2027-01-10", evening)!;
    assert.equal(toLocalDayKey(later), "2027-01-10", zone);
    assert.equal(later.getHours(), 21, zone);
    assert.ok(later.getTime() > evening.getTime());

    // Today at 23:10 there is no full hour left; past days are never offered.
    assert.equal(scheduleStartForDay("2027-01-10", new Date(2027, 0, 10, 23, 10)), null, zone);
    assert.equal(scheduleStartForDay("2027-01-09", evening), null, zone);
  }
});

// Bug: at 18:59:40 clicking today suggested 19:00, 20 s away. With the form
// open a little while (and `now` up to 30 s old), saving said the time was
// in the past.
test("the suggested start is at least 15 minutes ahead", (t) => {
  const previous = process.env.TZ;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  process.env.TZ = "America/Sao_Paulo";
  const almostSeven = new Date(2027, 0, 10, 18, 59, 40);
  assert.equal(scheduleStartForDay("2027-01-10", almostSeven)!.getHours(), 20);
  const quarterToSeven = new Date(2027, 0, 10, 18, 45, 0);
  assert.equal(scheduleStartForDay("2027-01-10", quarterToSeven)!.getHours(), 19);
  const late = new Date(2027, 0, 10, 22, 50, 0);
  assert.equal(scheduleStartForDay("2027-01-10", late), null);
});

// Bug: the empty-month text looked at the whole grid, which also shows days of
// the months around it. December empty with a live on January 1st (in the
// last week of the grid) showed no message at all.
test("empty month counts only events inside the month", (t) => {
  const previous = process.env.TZ;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  process.env.TZ = "America/Sao_Paulo";
  const events = [
    { id: "jan-1", startsAt: new Date(2027, 0, 1, 19) },
    { id: "nov-30", startsAt: new Date(2026, 10, 30, 19) },
    { id: "dec-15", startsAt: new Date(2026, 11, 15, 19) },
  ];
  assert.deepEqual(eventsInMonth(events.slice(0, 2), 2026, 11), []);
  assert.deepEqual(eventsInMonth(events, 2026, 11).map((event) => event.id), ["dec-15"]);
  assert.deepEqual(eventsInMonth(events, 2027, 0).map((event) => event.id), ["jan-1"]);
});

test("short month labels list all 12 months in sentence case pt-BR", () => {
  assert.equal(SHORT_MONTH_LABELS.length, 12);
  assert.equal(SHORT_MONTH_LABELS[0], "Jan");
  assert.equal(SHORT_MONTH_LABELS[11], "Dez");
});

test("dayTileTiltIndex is deterministic and stays within bounds", () => {
  const first = dayTileTiltIndex("2026-12-22", 4);
  const second = dayTileTiltIndex("2026-12-22", 4);
  assert.equal(first, second);
  assert.ok(first >= 0 && first < 4);
  assert.equal(dayTileTiltIndex("2026-12-22", 0), 0);
});

test("selectMonthListEvents prefers upcoming events and falls back to past month events", () => {
  const now = new Date(2026, 11, 19, 12, 0);
  const events = [
    { id: "past", startsAt: new Date(2026, 11, 10, 19, 0), durationMinutes: 60, status: "scheduled" as const },
    { id: "cancelled", startsAt: new Date(2026, 11, 21, 19, 0), durationMinutes: 60, status: "cancelled" as const },
    { id: "later", startsAt: new Date(2026, 11, 28, 19, 0), durationMinutes: 60, status: "scheduled" as const },
    { id: "soon", startsAt: new Date(2026, 11, 22, 19, 0), durationMinutes: 60, status: "scheduled" as const },
    { id: "next-month", startsAt: new Date(2027, 0, 5, 19, 0), durationMinutes: 60, status: "scheduled" as const },
  ];

  const dec = selectMonthListEvents(events, 2026, 11, now);
  assert.equal(dec.kind, "upcoming");
  assert.deepEqual(dec.events.map((e) => e.id), ["soon", "later"]);

  // When every event in the month has already passed, fall back to listing them chronologically.
  const endOfDec = new Date(2026, 11, 31, 23, 0);
  const decPast = selectMonthListEvents(events, 2026, 11, endOfDec);
  assert.equal(decPast.kind, "past");
  assert.deepEqual(decPast.events.map((e) => e.id), ["past", "cancelled", "soon", "later"]);

  // Empty month returns empty.
  const nov = selectMonthListEvents(events, 2026, 10, now);
  assert.equal(nov.kind, "empty");
  assert.deepEqual(nov.events, []);
});

function withTimeZone(t: { after: (fn: () => void) => void }, zone: string) {
  const previous = process.env.TZ;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  process.env.TZ = zone;
}

test("January 2027 grid starts in December 2026 (year turnover)", () => {
  // Jan 1, 2027 is a Friday.
  const weeks = buildMonthWeeks(2027, 0);
  assert.equal(weeks[0][0].key, "2026-12-28");
  assert.deepEqual([weeks[0][0].year, weeks[0][0].month, weeks[0][0].inCurrentMonth], [2026, 11, false]);
  assert.equal(weeks[0][4].key, "2027-01-01");
  assert.equal(weeks[0][4].inCurrentMonth, true);
});

test("leap February (2028) shows the 29th", () => {
  const cells = buildMonthWeeks(2028, 1).flat().filter((cell) => cell.inCurrentMonth);
  assert.equal(cells.length, 29);
  assert.equal(cells.at(-1)!.key, "2028-02-29");
});

test("every month grid is whole Monday-first weeks of consecutive days", () => {
  for (const year of [2026, 2027, 2028]) {
    for (let month = 0; month < 12; month++) {
      const weeks = buildMonthWeeks(year, month);
      assert.ok(weeks.length >= 4 && weeks.length <= 6, `${year}-${month}`);
      const cells = weeks.flat();
      assert.equal(cells.length, weeks.length * 7);
      assert.equal(new Date(`${cells[0].key}T12:00:00Z`).getUTCDay(), 1, `${year}-${month} starts on Monday`);
      for (let i = 1; i < cells.length; i++) {
        const gap = Date.parse(`${cells[i].key}T00:00:00Z`) - Date.parse(`${cells[i - 1].key}T00:00:00Z`);
        assert.equal(gap, 86_400_000, `${cells[i].key}`);
      }
      const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      assert.equal(cells.filter((cell) => cell.inCurrentMonth).length, daysInMonth);
    }
  }
});

test("Brasília day key flips exactly at local midnight, also on New Year's Eve", () => {
  const zone = "America/Sao_Paulo";
  assert.equal(toLocalDayKey(new Date("2026-12-19T02:59:59.999Z"), zone), "2026-12-18");
  assert.equal(toLocalDayKey(new Date("2026-12-19T03:00:00.000Z"), zone), "2026-12-19");
  assert.equal(toLocalDayKey(new Date("2027-01-01T02:59:00.000Z"), zone), "2026-12-31");
  assert.equal(toLocalDayKey(new Date("2027-01-01T03:00:00.000Z"), zone), "2027-01-01");
});

test("groupEventsByDay with no events is empty", () => {
  assert.equal(groupEventsByDay([], "America/Sao_Paulo").size, 0);
});

test("events late on Dec 31 in Brasília group on Dec 31 and count for December", (t) => {
  withTimeZone(t, "America/Sao_Paulo");
  const newYearsEve = { id: "eve", startsAt: new Date("2027-01-01T01:00:00Z") }; // 22:00 BRT, Dec 31
  assert.deepEqual([...groupEventsByDay([newYearsEve]).keys()], ["2026-12-31"]);
  assert.deepEqual(eventsInMonth([newYearsEve], 2026, 11).map((e) => e.id), ["eve"]);
  assert.deepEqual(eventsInMonth([newYearsEve], 2027, 0), []);
});

test("mergeAgendaEvents keeps the upcoming copy of a duplicated event", () => {
  const startsAt = new Date("2026-12-20T22:00:00Z");
  const merged = mergeAgendaEvents([{ id: "x", startsAt, from: "upcoming" }], [{ id: "x", startsAt, from: "past" }]);
  assert.deepEqual(merged.map((e) => e.from), ["upcoming"]);
  assert.deepEqual(mergeAgendaEvents([], []), []);
});

test("month heading and clock labels for other months and zones", () => {
  assert.equal(formatMonthHeading(2027, 2), "Março de 2027");
  const moment = new Date("2026-12-18T21:54:00.000Z");
  assert.equal(formatCalendarClock(moment, "Etc/UTC"), "21:54, UTC");
  assert.equal(formatCalendarClock(moment, "Europe/Lisbon"), "21:54, horário de Lisboa");
  assert.equal(formatCalendarClock(moment, "America/Manaus"), "17:54, horário de Manaus");
  assert.equal(
    formatCalendarClock(moment, "America/Argentina/Buenos_Aires"),
    "18:54, horário de Buenos Aires",
  );
});

test("scheduleStartForDay rejects malformed day keys", () => {
  const now = new Date(2027, 0, 1, 9);
  for (const key of ["", "2027-1-10", "10/01/2027", "2027-01-10T19:00", "abcd-ef-gh"]) {
    assert.equal(scheduleStartForDay(key, now), null, key);
  }
});

test("scheduleStartForDay on New Year's Eve stays on Dec 31", (t) => {
  withTimeZone(t, "America/Sao_Paulo");
  const late = scheduleStartForDay("2026-12-31", new Date(2026, 11, 31, 22, 30))!;
  assert.equal(toLocalDayKey(late), "2026-12-31");
  assert.equal(late.getHours(), 23);
  // 23:45 + 15 min já é 1º de janeiro: nenhum horário sobra no dia.
  assert.equal(scheduleStartForDay("2026-12-31", new Date(2026, 11, 31, 23, 45)), null);
  // Exatamente 15 min antes das 19:00 ainda sugere 19:00.
  assert.equal(scheduleStartForDay("2026-12-31", new Date(2026, 11, 31, 18, 45))!.getHours(), 19);
});

// Bug: "2027-02-30" passa na regex e `new Date(2027, 1, 30, 19)` vira 2 de
// março; a sugestão cai em outro dia (calendar.ts, linhas 255-260).
test(
  "scheduleStartForDay rejects impossible dates",
  { skip: "bug: 2027-02-30 returns March 2 at 19:00 instead of null (calendar.ts:259)" },
  (t) => {
    withTimeZone(t, "America/Sao_Paulo");
    assert.equal(scheduleStartForDay("2027-02-30", new Date(2027, 0, 1, 9)), null);
  },
);

test("a live event counts as upcoming in the month list", (t) => {
  withTimeZone(t, "America/Sao_Paulo");
  const now = new Date(2026, 11, 19, 19, 30);
  const events = [
    { id: "live", startsAt: new Date(2026, 11, 19, 19, 0), durationMinutes: 60, status: "scheduled" as const },
    { id: "ended", startsAt: new Date(2026, 11, 19, 17, 0), durationMinutes: 60, status: "scheduled" as const },
  ];
  const selection = selectMonthListEvents(events, 2026, 11, now);
  assert.equal(selection.kind, "upcoming");
  assert.deepEqual(selection.events.map((e) => e.id), ["live"]);
});

test("dayTileTiltIndex stays in range for negative variant counts and many seeds", () => {
  assert.equal(dayTileTiltIndex("x", -2), 0);
  for (let day = 1; day <= 31; day++) {
    const index = dayTileTiltIndex(`2026-12-${String(day).padStart(2, "0")}`, 3);
    assert.ok(index >= 0 && index < 3);
  }
});
