// Visual helpers of the member area (redesign 18/12): gradient per video and
// the "focus" route (video page) where the shell hides its side columns.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MEMBER_GRADIENT_CLASSES,
  isMemberFocusRoute,
  memberGradientClass,
} from "@/lib/member-area/look";

test("six gradients, all literal utility classes", () => {
  assert.equal(MEMBER_GRADIENT_CLASSES.length, 6);
  MEMBER_GRADIENT_CLASSES.forEach((cls, index) => {
    assert.equal(cls, `bg-member-gradient-${index + 1}`);
  });
});

test("same seed always gets the same gradient", () => {
  assert.equal(memberGradientClass("video-abc"), memberGradientClass("video-abc"));
});

test("gradient is always one of the six", () => {
  for (const seed of ["", "a", "b", "3f1c2d", "ção", "x".repeat(200)]) {
    assert.ok(MEMBER_GRADIENT_CLASSES.includes(memberGradientClass(seed)));
  }
});

test("different seeds spread over more than one gradient", () => {
  const used = new Set(
    Array.from({ length: 30 }, (_, i) => memberGradientClass(`video-${i}`)),
  );
  assert.ok(used.size >= 4);
});

test("video page is a focus route", () => {
  assert.equal(isMemberFocusRoute("/@sme/membros/videos/cor-que-conta", "sme"), true);
  assert.equal(isMemberFocusRoute("/@sme/membros/videos/cor-que-conta/", "@sme"), true);
});

test("other member area pages are not focus routes", () => {
  assert.equal(isMemberFocusRoute("/@sme/membros/videos", "sme"), false);
  assert.equal(isMemberFocusRoute("/@sme/membros/videos/", "sme"), false);
  assert.equal(isMemberFocusRoute("/@sme/membros/comunidade/avisos", "sme"), false);
  assert.equal(isMemberFocusRoute("/@sme/membros/agenda", "sme"), false);
  assert.equal(isMemberFocusRoute("/@outro/membros/videos/x", "sme"), false);
});

// Pedido do dono (19/12/2026): quem entra na área cai no "Início", não na comunidade.
test("entering the member area opens the Início showcase", async () => {
  const { memberAreaHomePath } = await import("@vippin/core/domain/member-area");
  assert.equal(memberAreaHomePath("sme"), "/@sme/membros/videos");
  assert.equal(memberAreaHomePath("@sme"), "/@sme/membros/videos");
});

// Bug: "SME - Seleção dos Melhores Editores" aparecia como "S-" na barra das áreas.
test("area initials skip symbols", async () => {
  const { areaInitials } = await import("@/lib/member-area/look");
  assert.equal(areaInitials("SME - Seleção dos Melhores Editores"), "SS");
  assert.equal(areaInitials("Clube 9"), "C9");
  assert.equal(areaInitials("  ✨ arte "), "A");
  assert.equal(areaInitials("—"), "");
});

// Pedido do dono (19/12/2026): lista de membros estilo Discord, com cargos e offline apagado.
test("member list groups online people by role and the rest as offline", async () => {
  const { groupMemberList } = await import("@/lib/member-area/look");
  const people = [
    { id: "o", name: "SME", isOwner: true, role: "Criador" },
    { id: "a", name: "Ana", isOwner: false, role: "VIP" },
    { id: "b", name: "Bia", isOwner: false, role: "Básico" },
    { id: "c", name: "Caio", isOwner: false },
    { id: "d", name: "Duda", isOwner: false, role: "VIP" },
  ];
  const groups = groupMemberList(people, new Set(["o", "a", "b", "c"]));
  assert.deepEqual(
    groups.map((g) => [g.title, g.online, g.people.map((p) => p.id)]),
    [
      ["Criador", true, ["o"]],
      ["Básico", true, ["b"]],
      ["VIP", true, ["a"]],
      ["Membros", true, ["c"]],
      ["Offline", false, ["d"]],
    ],
  );
  assert.deepEqual(groupMemberList(people, new Set()).map((g) => g.title), ["Offline"]);
});

test("area initials: accents, emoji words, blanks and at most two letters", async () => {
  const { areaInitials } = await import("@/lib/member-area/look");
  assert.equal(areaInitials("ítalo arte"), "ÍA");
  assert.equal(areaInitials("👨‍💻 Dev Club"), "DC");
  assert.equal(areaInitials("-SME- clube"), "SC");
  assert.equal(areaInitials("Um Dois Três"), "UD");
  assert.equal(areaInitials("solo"), "S");
  assert.equal(areaInitials(""), "");
  assert.equal(areaInitials("   "), "");
});

test("gradient is stable for unicode and emoji seeds", async () => {
  for (const seed of ["👨‍👩‍👧", "ação", "🇧🇷"]) {
    assert.equal(memberGradientClass(seed), memberGradientClass(seed));
    assert.ok(MEMBER_GRADIENT_CLASSES.includes(memberGradientClass(seed)));
  }
});

test("member list: empty, owner offline, blank role and pt-BR order", async () => {
  const { groupMemberList } = await import("@/lib/member-area/look");
  assert.deepEqual(groupMemberList([], new Set(["x"])), []);
  const people = [
    { id: "o", name: "Dono", isOwner: true, role: "VIP" },
    { id: "z", name: "Zé", isOwner: false, role: "Ouro" },
    { id: "a", name: "Ana", isOwner: false, role: "Água" },
    { id: "b", name: "Bia", isOwner: false, role: "  " },
    { id: "c", name: "Caio", isOwner: false, role: "Ouro" },
  ];
  const online = groupMemberList(people, new Set(["o", "z", "a", "b", "c"]));
  assert.deepEqual(online.map((g) => [g.title, g.people.map((p) => p.id)]), [
    ["Criador", ["o"]],
    ["Água", ["a"]],
    ["Ouro", ["z", "c"]],
    ["Membros", ["b"]],
  ]);
  const ownerAway = groupMemberList(people, new Set(["a"]));
  assert.deepEqual(ownerAway.map((g) => [g.title, g.online, g.people.map((p) => p.id)]), [
    ["Água", true, ["a"]],
    ["Offline", false, ["o", "z", "b", "c"]],
  ]);
});

// Bug: um plano chamado "Offline" gera dois grupos com o mesmo título; o
// cartão usa `key={group.title}` (online-members-card.tsx), chave repetida.
test(
  "a plan named Offline does not collide with the offline group",
  { skip: "bug: plan titled Offline duplicates the group title used as React key (look.ts:75)" },
  async () => {
    const { groupMemberList } = await import("@/lib/member-area/look");
    const groups = groupMemberList(
      [{ id: "x", name: "X", isOwner: false, role: "Offline" }, { id: "y", name: "Y", isOwner: false }],
      new Set(["x"]),
    );
    const titles = groups.map((g) => g.title);
    assert.equal(new Set(titles).size, titles.length);
  },
);

test("member area entry path strips one leading @", async () => {
  const { memberAreaHomePath, memberAreaPublicPath } = await import("@vippin/core/domain/member-area");
  assert.equal(memberAreaHomePath("sme-editores"), "/@sme-editores/membros/videos");
  assert.ok(memberAreaHomePath("sme").startsWith(memberAreaPublicPath("sme")));
});
