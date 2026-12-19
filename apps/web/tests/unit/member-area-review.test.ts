import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  membershipLabel,
  reviewAgeLabel,
  reviewEligibility,
  validateReview,
  summarizeReviews,
} from "@vippin/core/domain/member-area-review";

import { toMemberAreaReview } from "@vippin/supabase/infrastructure/supabase/supabase-member-area-review-repository";

describe("summarizeReviews", () => {
  it("sem avaliações não tem média", () => {
    assert.deepEqual(summarizeReviews([]), { average: null, count: 0 });
  });

  it("média com uma casa", () => {
    assert.deepEqual(summarizeReviews([{ rating: 5 }, { rating: 5 }, { rating: 4 }]), {
      average: 4.7,
      count: 3,
    });
  });
});

describe("membershipLabel", () => {
  it("dias e meses, no singular e no plural", () => {
    assert.equal(membershipLabel(1, true), "Membro há 1 dia");
    assert.equal(membershipLabel(12, true), "Membro há 12 dias");
    assert.equal(membershipLabel(34, true), "Membro há 1 mês");
    assert.equal(membershipLabel(60, false), "Foi membro por 2 meses");
  });
});

describe("reviewAgeLabel", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

  it("hoje, ontem, dias, meses e anos", () => {
    assert.equal(reviewAgeLabel(daysAgo(0), now), "hoje");
    assert.equal(reviewAgeLabel(daysAgo(1), now), "ontem");
    assert.equal(reviewAgeLabel(daysAgo(22), now), "há 22 dias");
    assert.equal(reviewAgeLabel(daysAgo(90), now), "há 3 meses");
    assert.equal(reviewAgeLabel(daysAgo(400), now), "há 1 ano");
  });
});

it("valida nota inteira e conta caracteres Unicode após remover espaços", () => {
  for (const rating of [0, 6, 2.5, "5", null, NaN]) assert.ok(validateReview(rating, "1234567890"));
  for (const text of [null, 123, " 123456789 ", "a".repeat(2001)]) assert.ok(validateReview(5, text));
  assert.equal(validateReview(1, " 1234567890 "), null);
  assert.equal(validateReview(5, "😀".repeat(2000)), null);
});

it("exige sete dias pagos completos, inclusive para ex-membros, e exclui o dono", () => {
  const access = { owner: false, paidSeconds: 604800, availableAt: null };
  assert.equal(reviewEligibility(null).blockReason, "not_logged_in");
  assert.equal(reviewEligibility({ ...access, owner: true }).blockReason, "owner");
  assert.equal(reviewEligibility({ ...access, paidSeconds: null }).blockReason, "never_member");
  assert.deepEqual(reviewEligibility({ ...access, paidSeconds: 604799, availableAt: "2027-01-01T00:00:00Z" }),
    { canReview: false, blockReason: "too_soon", availableAt: "2027-01-01T00:00:00Z" });
  assert.deepEqual(reviewEligibility({ ...access, paidSeconds: 1 }), { canReview: false, blockReason: "too_soon" });
  assert.deepEqual(reviewEligibility(access), { canReview: true, blockReason: null });
});

it("mapeia apenas os campos públicos da avaliação", () => {
  const row = { id: "r", rating: 4, text: "Muito bom!", created_at: "2026-12-18T00:00:00Z",
    member_for_days: 8, still_member: false, author_id: "a", author_name: "Ana",
    avatar_path: null, avatar_url: "https://example.org/a", hidden: true, email: "private" };
  assert.deepEqual(toMemberAreaReview(row), { id: "r", rating: 4, text: row.text,
    createdAt: new Date(row.created_at), memberForDays: 8, stillMember: false,
    author: { id: "a", name: "Ana", avatarPath: undefined, avatarUrl: row.avatar_url } });
});
