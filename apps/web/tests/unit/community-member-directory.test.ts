// "Membros" tab of the member area: path and the search term sanitizer shared
// with the `@` autocomplete (commas, quotes and parentheses break the `or` filter).
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MEMBER_DIRECTORY_PAGE_SIZE,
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
