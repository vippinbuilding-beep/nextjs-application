// "Membros" tab of the member area: path and the search term sanitizer shared
// with the `@` autocomplete (commas, quotes and parentheses break the `or` filter).
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MEMBER_DIRECTORY_PAGE_SIZE,
  memberDirectoryNextOffset,
  memberDirectoryPath,
  sanitizePeopleQuery,
} from "@vippin/core/domain/community";

test("directory path lives inside the member area", () => {
  assert.equal(memberDirectoryPath("sme"), "/@sme/membros/pessoas");
});

test("page size is a sane positive number", () => {
  assert.ok(MEMBER_DIRECTORY_PAGE_SIZE >= 12 && MEMBER_DIRECTORY_PAGE_SIZE <= 100);
});

test("query drops the leading @ and surrounding spaces", () => {
  assert.equal(sanitizePeopleQuery("  @ana "), "ana");
});

test("query removes characters that break the PostgREST or-filter", () => {
  assert.equal(sanitizePeopleQuery('a,b(c)"d'), "abcd");
});

test("query is capped at 40 characters", () => {
  assert.equal(sanitizePeopleQuery("x".repeat(80)).length, 40);
});

// Bug: "Ver mais" clicked within 300 ms of typing a search sent the offset of
// the previous list (offset=48&q=ana) and skipped results 24–47.
test("Ver mais waits for the first page of a new search", () => {
  const owner = { isOwner: true };
  const member = { isOwner: false };
  const list = { query: "", people: [owner, ...Array(48).fill(member)] };
  assert.equal(memberDirectoryNextOffset(list, ""), 48);
  assert.equal(memberDirectoryNextOffset(list, "ana"), null);
  assert.equal(memberDirectoryNextOffset(null, ""), null);
  assert.equal(memberDirectoryNextOffset({ query: "ana", people: Array(24).fill(member) }, "ana"), 24);
});
