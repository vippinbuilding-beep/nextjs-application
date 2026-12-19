// A rota dos e-mails da agenda usa um secret próprio: o CRON_SECRET dos crons
// de produto físico não abre ela, e o dela não abre os outros crons.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

const { isCronAuthorized } = await import("@/lib/cron/auth");

const req = (secret: string) =>
  new NextRequest("https://vippin.test/api/cron/member-event-emails", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}` },
  });

test("secret da área de membros é separado do CRON_SECRET", () => {
  process.env.CRON_SECRET = "geral";
  process.env.MEMBER_AREA_CRON_SECRET = "membros";
  const member = process.env.MEMBER_AREA_CRON_SECRET;

  assert.equal(isCronAuthorized(req("membros"), member), true);
  assert.equal(isCronAuthorized(req("geral"), member), false);
  // Os outros crons continuam no CRON_SECRET.
  assert.equal(isCronAuthorized(req("geral")), true);
  assert.equal(isCronAuthorized(req("membros")), false);
});

test("sem secret configurado, ninguém entra", () => {
  assert.equal(isCronAuthorized(req(""), undefined), false);
  assert.equal(isCronAuthorized(req("undefined"), undefined), false);
});
