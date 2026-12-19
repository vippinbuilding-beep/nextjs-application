import assert from "node:assert/strict";
import { test } from "node:test";
import { CHANNEL_EMOJI_SUGGESTIONS, normalizeChannelEmoji } from "@vippin/core/domain/community";

// Pedido do dono (19/12/2026): canais com emoji antes do nome, como no Discord.
test("channel emoji keeps one emoji and drops anything else", () => {
  assert.equal(normalizeChannelEmoji("📢"), "📢");
  assert.equal(normalizeChannelEmoji("  💡 dicas"), "💡");
  assert.equal(normalizeChannelEmoji("👍🏽"), "👍🏽");
  assert.equal(normalizeChannelEmoji("🇧🇷"), "🇧🇷");
  assert.equal(normalizeChannelEmoji("👨‍💻"), "👨‍💻");
  assert.equal(normalizeChannelEmoji("a"), "");
  assert.equal(normalizeChannelEmoji("1"), "");
  assert.equal(normalizeChannelEmoji(""), "");
  for (const emoji of CHANNEL_EMOJI_SUGGESTIONS) assert.equal(normalizeChannelEmoji(emoji), emoji);
});

test("channel emoji: ZWJ sequences, flags and text-style symbols stay whole", () => {
  assert.equal(normalizeChannelEmoji("👨‍👩‍👧"), "👨‍👩‍👧");
  assert.equal(normalizeChannelEmoji("🧑🏽‍💻"), "🧑🏽‍💻");
  assert.equal(normalizeChannelEmoji("🏳️‍🌈"), "🏳️‍🌈");
  assert.equal(normalizeChannelEmoji("❤️"), "❤️");
  assert.equal(normalizeChannelEmoji("©️"), "©️");
  assert.equal(normalizeChannelEmoji("🔥fogo"), "🔥");
  assert.equal(normalizeChannelEmoji("🎬 🎥"), "🎬");
});

test("channel emoji: keycaps, text first, symbols and blanks become empty", () => {
  assert.equal(normalizeChannelEmoji("1️⃣"), "");
  assert.equal(normalizeChannelEmoji("#️⃣"), "");
  assert.equal(normalizeChannelEmoji("a🔥"), "");
  assert.equal(normalizeChannelEmoji("*"), "");
  assert.equal(normalizeChannelEmoji("#"), "");
  assert.equal(normalizeChannelEmoji("   "), "");
  assert.equal(normalizeChannelEmoji("é"), "");
});
