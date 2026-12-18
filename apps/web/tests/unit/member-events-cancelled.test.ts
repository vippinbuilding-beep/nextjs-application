// Bug: the calendar dropped cancelled events while the list showed them
// crossed out, so the same event was in one view and missing from the other.
import assert from "node:assert/strict";
import test from "node:test";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "test";

type Row = Record<string, unknown>;

/** Tiny PostgREST stand-in: applies eq/neq/gte/lt to rows in memory. */
function fakeTable(rows: Row[]) {
  const filters: ((row: Row) => boolean)[] = [];
  const builder = {
    select: () => builder,
    eq: (column: string, value: unknown) => (filters.push((row) => row[column] === value), builder),
    neq: (column: string, value: unknown) => (filters.push((row) => row[column] !== value), builder),
    gte: (column: string, value: string) => (filters.push((row) => String(row[column]) >= value), builder),
    lt: (column: string, value: string) => (filters.push((row) => String(row[column]) < value), builder),
    order: () => builder,
    then: (resolve: (value: { data: Row[]; error: null }) => unknown) =>
      resolve({ data: rows.filter((row) => filters.every((keep) => keep(row))), error: null }),
  };
  return builder;
}

const row = (id: string, status: string, startsAt: string): Row => ({
  id, area_id: "area", slug: id, title: id, description: null, starts_at: startsAt,
  duration_minutes: 60, cover_path: null, cover_mime: null, plan_ids: null, status,
  cancelled_at: status === "cancelled" ? startsAt : null, created_at: null, updated_at: null,
});

test("the calendar keeps cancelled events, like the list view", async (t) => {
  const { supabase } = await import("@vippin/supabase/client/client");
  const { memberEventRepository } = await import("@vippin/supabase/factories/repository-factory");
  t.mock.method(supabase, "from", () => fakeTable([
    row("live", "scheduled", "2027-01-10T22:00:00.000Z"),
    row("dropped", "cancelled", "2027-01-12T22:00:00.000Z"),
    row("next-month", "scheduled", "2027-02-03T22:00:00.000Z"),
  ]));
  const events = await memberEventRepository.listInRange(
    "area", new Date("2027-01-01T00:00:00Z"), new Date("2027-02-01T00:00:00Z")
  );
  assert.deepEqual(events.map((event) => [event.id, event.status]), [
    ["live", "scheduled"],
    ["dropped", "cancelled"],
  ]);
});
