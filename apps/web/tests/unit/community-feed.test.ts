// Regras do fluxo da comunidade estilo Discord (agrupamento, citação, não lidas,
// "Responder" e links antigos de notificação). Sem banco.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { CommunityPost } from "@vippin/core/models/community";

// O agrupamento compara o dia no fuso de São Paulo.
process.env.TZ = "America/Sao_Paulo";

const {
  startsGroup,
  resolveQuote,
  firstUnreadIndex,
  canReply,
  normalizeFocusParam,
  prependUnique,
} = await import("@/lib/community/feed");

let seq = 0;
function post(
  input: {
    at?: string;
    author?: string;
    replyToId?: string;
    deleted?: boolean;
    id?: string;
    fromThread?: boolean;
  } = {}
): CommunityPost {
  const at = input.at ?? "2027-01-10T12:00:00Z";
  // Horários sem data assumem 2027-01-10 (UTC).
  const iso = at.includes("T") ? at : `2027-01-10T${at.length === 5 ? `${at}:00` : at}Z`;
  seq += 1;
  return {
    id: input.id ?? `p${seq}`,
    channelId: "c1",
    areaId: "a1",
    authorId: input.author ?? "a",
    replyToId: input.replyToId,
    fromThread: input.fromThread ?? false,
    body: "oi",
    attachments: [],
    mentions: [],
    deletedAt: input.deleted ? new Date(iso) : undefined,
    createdAt: new Date(iso),
  };
}

test("agrupa mesmo autor até 5 min e no mesmo dia", () => {
  assert.equal(startsGroup(undefined, post({ at: "2027-01-10T12:00:00Z" })), true);
  assert.equal(startsGroup(post({ at: "12:00" }), post({ at: "12:04:59" })), false);
  assert.equal(startsGroup(post({ at: "12:00" }), post({ at: "12:05:01" })), true);
  assert.equal(startsGroup(post({ author: "a" }), post({ author: "b" })), true);
  // Virada do dia em São Paulo (23:59 -> 00:01).
  assert.equal(
    startsGroup(post({ at: "2027-01-10T02:59:00Z" }), post({ at: "2027-01-10T03:01:00Z" })),
    true
  );
  assert.equal(startsGroup(post({}), post({ replyToId: "x" })), true);
  assert.equal(startsGroup(post({ deleted: true }), post({})), true);
});

test("citação: carregada, apagada e ausente", () => {
  const original = post({ id: "o1" });
  const apagada = post({ id: "o2", deleted: true });
  const known = new Map([
    [original.id, original],
    [apagada.id, apagada],
  ]);
  assert.deepEqual(resolveQuote("o1", known), { kind: "post", post: original });
  assert.deepEqual(resolveQuote("o2", known), { kind: "deleted" });
  assert.deepEqual(resolveQuote("zzz", known), { kind: "missing" });
});

test("citação de mensagem fora da página carregada usa o mapa buscado por id", () => {
  // Bug evitado: resposta a algo de semanas atrás não estava na lista paginada.
  const antiga = post({ id: "velha", at: "2026-12-01T10:00:00Z" });
  const buscados = new Map([[antiga.id, antiga]]);
  assert.deepEqual(resolveQuote("velha", buscados), { kind: "post", post: antiga });
  assert.deepEqual(resolveQuote("velha", new Map()), { kind: "missing" });
});

test("primeira não lida ignora as minhas e sem leitura não marca nada", () => {
  const lido = new Date("2027-01-10T12:00:00Z");
  const posts = [
    post({ at: "11:00", author: "b" }),
    post({ at: "12:30", author: "me" }),
    post({ at: "12:40", author: "b" }),
    post({ at: "12:50", author: "c" }),
  ];
  assert.equal(firstUnreadIndex(posts, undefined, "me"), -1);
  assert.equal(firstUnreadIndex(posts, lido, "me"), 2);
  assert.equal(firstUnreadIndex(posts.slice(0, 2), lido, "me"), -1);
  assert.equal(firstUnreadIndex([], lido, "me"), -1);
});

test("canReply bloqueia silenciado, avisos para membro e mensagem apagada", () => {
  const base = { muted: false, postPolicy: "members" as const, isOwner: false, deleted: false };
  assert.equal(canReply(base), true);
  assert.equal(canReply({ ...base, postPolicy: "creator_only", isOwner: true }), true);
  assert.equal(canReply({ ...base, postPolicy: "creator_only" }), false);
  assert.equal(canReply({ ...base, muted: true }), false);
  assert.equal(canReply({ ...base, muted: true, postPolicy: "creator_only", isOwner: true }), false);
  assert.equal(canReply({ ...base, deleted: true }), false);
});

test("link antigo ?thread= vira foco no post", () => {
  // Bug evitado: notificações já entregues apontam para ?thread=<id>.
  assert.equal(normalizeFocusParam(new URLSearchParams("thread=abc")), "abc");
  assert.equal(normalizeFocusParam(new URLSearchParams("post=def&thread=abc")), "def");
  assert.equal(normalizeFocusParam(new URLSearchParams("")), null);
  assert.equal(normalizeFocusParam(new URLSearchParams("post=&thread=abc")), "abc");
});

test("não lidas: resposta de thread convertida não abre o divisor", () => {
  // Bug: o divisor "Novas mensagens" parava numa resposta de thread antiga
  // convertida, que a contagem do banco já não trata como nova.
  const lido = new Date("2027-01-10T11:00:00Z");
  const convertida = post({ at: "11:30", author: "b", fromThread: true });
  const nova = post({ at: "11:45", author: "b" });
  assert.equal(firstUnreadIndex([post({ at: "10:00" }), convertida, nova], lido, "me"), 2);
  assert.equal(firstUnreadIndex([convertida], lido, "me"), -1);
});

test("carregar antigas não duplica o que um salto já trouxe", () => {
  // Bug: "carregar antigas" correndo junto com um salto para uma mensagem
  // repetia posts no fluxo (chaves duplicadas no React).
  const a = post({ id: "a" });
  const b = post({ id: "b" });
  const c = post({ id: "c" });
  assert.deepEqual(
    prependUnique([a, b], [b, c]).map((item) => item.id),
    ["a", "b", "c"]
  );
  assert.deepEqual(
    prependUnique([a], undefined).map((item) => item.id),
    ["a"]
  );
  assert.deepEqual(
    prependUnique([b, c], [b, c]).map((item) => item.id),
    ["b", "c"]
  );
});
