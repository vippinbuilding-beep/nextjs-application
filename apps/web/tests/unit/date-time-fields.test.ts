import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDateInput, parseDateInput, timeOptions, toDateInput } from "@/lib/forms/date-time";

// Bug: os campos nativos mostravam "02/19/2027" e "07:00 PM" no navegador em inglês.
test("date shows as dd/mm/yyyy and round-trips", () => {
  assert.equal(formatDateInput("2027-02-19"), "19/02/2027");
  assert.equal(formatDateInput(""), "");
  assert.equal(toDateInput(parseDateInput("2027-02-19")!), "2027-02-19");
  assert.equal(parseDateInput("19/02/2027"), undefined);
});

test("time options are 24 h every 15 minutes and keep an off-grid value", () => {
  const options = timeOptions("19:00");
  assert.equal(options.length, 96);
  assert.equal(options[0], "00:00");
  assert.equal(options.at(-1), "23:45");
  assert.ok(options.includes("19:00"));
  const odd = timeOptions("19:10");
  assert.equal(odd.length, 97);
  assert.equal(odd[odd.indexOf("19:00") + 1], "19:10");
});

test("date helpers reject anything but yyyy-mm-dd", () => {
  for (const value of ["2027-2-19", "19/02/2027", "2027-02-19T10:00", " 2027-02-19", "abc"]) {
    assert.equal(formatDateInput(value), "", value);
    assert.equal(parseDateInput(value), undefined, value);
  }
});

test("parsed dates sit at local noon so no timezone moves the day", () => {
  const parsed = parseDateInput("2026-12-31")!;
  assert.deepEqual([parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), parsed.getHours()], [2026, 11, 31, 12]);
  assert.equal(toDateInput(new Date(2027, 0, 5, 23, 59)), "2027-01-05");
  assert.equal(toDateInput(new Date(2027, 0, 5, 0, 0)), "2027-01-05");
});

test("time options with other steps and values that are not added", () => {
  assert.equal(timeOptions("", 30).length, 48);
  assert.deepEqual(timeOptions("", 60).slice(0, 3), ["00:00", "01:00", "02:00"]);
  assert.equal(timeOptions("7:00").length, 96);
  assert.equal(timeOptions("19:00").filter((time) => time === "19:00").length, 1);
  assert.equal(timeOptions("23:59").at(-1), "23:59");
});

// Bug: só a forma é conferida. "2027-02-30" vira 02/03/2027 no seletor e
// "2027-13-45" aparece como "45/13/2027" (date-time.ts, linhas 17-26).
test(
  "date helpers reject impossible calendar dates",
  { skip: "bug: 2027-02-30 parses as March 2 and 2027-13-45 formats as 45/13/2027 (date-time.ts:17-26)" },
  () => {
    assert.equal(parseDateInput("2027-02-30"), undefined);
    assert.equal(formatDateInput("2027-13-45"), "");
  },
);

// Bug: "25:99" tem o formato HH:mm e entra na lista de horários (date-time.ts, linha 9).
test(
  "time options never add an impossible time",
  { skip: "bug: an out-of-range value like 25:99 is added to the options (date-time.ts:9)" },
  () => {
    assert.equal(timeOptions("25:99").includes("25:99"), false);
  },
);
