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
