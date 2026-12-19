# Área de membros: comunidade estilo Discord, apresentação e ajustes gerais — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trocar as threads da comunidade por resposta citada no fluxo (com avisos só leitura), encher a página de apresentação da área com criador, canais e próximos eventos, e melhorar a navegação do membro.

**Architecture:** O banco ganha `community_posts.reply_to_id` e converte as threads antigas; a regra de avisos só leitura e as notificações mudam nos gatilhos. A apresentação lê uma função `SECURITY DEFINER` que devolve só campos liberados. A UI da comunidade continua client-side (sem Motion estático); regras de exibição viram funções puras testadas com `node --test`.

**Tech Stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind v4 + `@vippin/ui`, Supabase (Postgres/RLS/Storage), testes com `node --test` e SQL com `assert` + `ROLLBACK`.

**Spec:** `docs/superpowers/specs/2026-12-17-area-de-membros-comunidade-apresentacao-design.md`

## Global Constraints

- Todo texto de UI em pt-BR, sentence case, sem `uppercase`/`tracking-wide`, sem metadados colados com "·" (exceto o rótulo "Ao vivo agora · Entrar", fixado na spec).
- Só tokens de cor; funciona em claro e escuro; borda **ou** sombra, nunca as duas.
- Sem Motion estático nas telas tocadas; animar só `transform`, `opacity`, `clip-path`; nada de `transition-all`; único loop permitido: o ponto "ao vivo".
- Efeitos de hover só em `(hover: hover) and (pointer: fine)` (variante `mouse:` do projeto).
- Barras fixas: `bg-background/95`, sem `backdrop-blur`; espaço reservado para evitar CLS.
- Migrations em `apps/web/supabase/migrations/`, uma por assunto, prefixo de data único: `20270105` (respostas), `20270106` (preview pública), `20270107` (resumo de "Minhas áreas").
- Ao redefinir `private.community_posts_notify`, `private.can_post_in_community` ou `public.get_channel_unread_counts`, partir da definição **atual** do banco (`pg_get_functiondef`): `20261220_member_subscriptions.sql` trocou o filtro para `m.status in ('ativa', 'inadimplente')` por substituição de texto.
- Repository pattern: nada de Supabase direto em client component; Server Component pode usar `createSupabaseServerClient`.
- Agrupamento: mesmo autor, mesmo dia, até **5 min** depois, sem citação.
- Long-press: **400 ms**.
- Eventos na apresentação: até **3**, futuros, não cancelados.
- Link da chamada libera **15 min** antes (já existente em `getMemberEventPhase`).
- Antes do PR: `pnpm lint`, `pnpm typecheck`, `pnpm build` (conferir tamanho das rotas `/[creator]/membros` e da comunidade), `pnpm --filter @vippin/web test`, e os SQL de `apps/web/supabase/tests/` num banco de teste.
- Commits separados por frente; um PR só no fim.

## Review Focus

1. **Citação de mensagem fora da página carregada** (resposta a algo de semanas atrás): a citação mostra o trecho (buscado por id), e o clique leva até ela ou avisa que é antiga demais, sem travar a rolagem. Teste em Task 3 (`resolveQuote` com original ausente da lista mas presente no mapa buscado).
2. **Membro silenciado ou sem acesso ao canal clicando em "Responder"**: a faixa "Respondendo a…" não aparece, vale a mensagem de bloqueio atual. Teste em Task 3 (`canReply`).
3. **Link antigo de notificação `?thread=<id>`** abre o canal focado na mensagem, inclusive quando `<id>` era uma resposta convertida. Teste em Task 3 (`normalizeFocusParam`).
4. **Área em rascunho aberta por visitante pela URL** não vaza canais nem eventos pela função pública. Teste em Task 5 (SQL).
5. **Evento cancelado ou passado** nunca aparece na apresentação nem tem capa pública. Teste em Task 5 (SQL) e Task 6 (unit).

---

## File Structure

| Arquivo | Responsabilidade |
|---|---|
| `apps/web/supabase/migrations/20270105_community_post_replies.sql` | `reply_to_id`, conversão das threads, avisos só leitura, notificações, não lidas |
| `apps/web/supabase/migrations/20270106_member_area_preview.sql` | `public.get_member_area_preview(uuid)` |
| `apps/web/supabase/migrations/20270107_member_area_summaries.sql` | `public.get_my_member_area_summaries()` |
| `apps/web/supabase/tests/community_rls.sql` (modificar) | casos de resposta citada e avisos só leitura |
| `apps/web/supabase/tests/member_area_preview.sql` (novo) | casos da função pública e do resumo |
| `packages/core/src/models/community.ts`, `repositories/community-repository.ts` | modelo sem thread, `replyToId` |
| `packages/supabase/src/infrastructure/supabase/supabase-community-repository.ts` | consultas novas |
| `packages/core/src/models/member-area.ts`, `repositories/member-area-repository.ts`, `packages/supabase/.../supabase-member-area-repository.ts` | `MemberAreaSummary`, `listMySummaries` |
| `apps/web/src/lib/community/feed.ts` (novo) | regras puras do fluxo |
| `apps/web/src/lib/member-area/preview.ts` (novo) | tipo + mapeamento da preview, menor preço |
| `apps/web/src/lib/member-events/public-cover.ts` (novo) | regra pura da capa pública |
| `apps/web/src/lib/member-events/highlight.ts` (novo) | evento em destaque (agenda e cartão da lateral) |
| `apps/web/src/components/community/*` | UI do chat |
| `apps/web/src/components/member-area/presentation/*` (novo) | seções da apresentação |
| `apps/web/tests/unit/community-feed.test.ts`, `member-area-preview.test.ts`, `member-events-highlight.test.ts` | testes puros |

---

### Task 1: Banco — respostas citadas, conversão das threads e avisos só leitura

**Files:**
- Create: `apps/web/supabase/migrations/20270105_community_post_replies.sql`
- Modify: `apps/web/supabase/tests/community_rls.sql`

**Interfaces:**
- Produces: coluna `community_posts.reply_to_id uuid null references community_posts(id) on delete set null`; coluna `community_posts.from_thread boolean not null default false`; função `private.convert_thread_replies() returns integer` (linhas convertidas); `private.can_post_in_community(uuid, uuid)` mantém a assinatura (o segundo argumento passa a ser ignorado).

- [ ] **Step 1: Atualizar e escrever os casos SQL que devem falhar**

Em `community_rls.sql`:
- Bloco do membro B: trocar o caso "Resposta em thread de #avisos é permitida" por um que espera erro: membro B inserindo em `#avisos` com `parent_id` **e** com `reply_to_id` → `assert false, 'B: membro não publica em #avisos nem respondendo'`. Remover a asserção de `reply_count`.
- Novos casos (membro A em `#geral`):
  - post com `reply_to_id` de um post de `#geral` grava; um post com `reply_to_id` de um post de `#vip`/`#avisos` → erro `'A: citação de outro canal deveria falhar'`.
  - post com `reply_to_id` de post apagado → erro `'A: não cita mensagem apagada'`.
  - post novo com `parent_id` não nulo → erro `'A: thread não aceita mais posts'`.
  - resposta de A citando post de B gera 1 `notifications` `community_reply` para B com `href` terminando em `?post=<id da resposta>`.
- Bloco do criador: post em `#avisos` sem citação gera `community_announcement`; post em `#avisos` com `reply_to_id` de um aviso **não** gera `community_announcement` (`assert … = 0, 'criador: citação em avisos não dispara aviso geral'`).
- Conversão (como `postgres`, no fim, antes do `ROLLBACK`): `alter table community_posts disable trigger user`; inserir um post raiz e duas respostas legadas com `parent_id` e `created_at` crescentes; `enable trigger user`; `select private.convert_thread_replies()` = 2; conferir `parent_id is null`, `reply_to_id = raiz`, `from_thread`, `created_at` inalterado e que `get_channel_unread_counts` (como o membro, com leitura anterior às respostas) não conta as convertidas.

- [ ] **Step 2: Rodar o SQL num banco de teste e ver falhar**

Run: colar `community_rls.sql` no SQL Editor do projeto de teste (com as migrations atuais).
Expected: aborta em `B: membro não publica em #avisos nem respondendo`.

- [ ] **Step 3: Escrever a migration `20270105_community_post_replies.sql`**

Nesta ordem:
1. `add column reply_to_id` + índice `(reply_to_id) where reply_to_id is not null`; `add column from_thread`.
2. `private.community_posts_before_insert`: recusar `new.parent_id is not null` (`'Threads foram desativadas.'`, `errcode check_violation`); validar `reply_to_id` com a mesma checagem que hoje é feita para `parent_id` (existe, mesmo canal, não apagado); forçar `new.from_thread := false`.
3. `private.community_posts_before_update`: `reply_to_id` e `from_thread` imutáveis.
4. `private.can_post_in_community`: trocar `(c.post_policy = 'members' or p_parent_id is not null)` por `c.post_policy = 'members'`.
5. `private.community_posts_notify`: o ramo de resposta usa `new.reply_to_id`, título `author_name || ' respondeu você em #' || channel_row.name`; `post_href` sempre `base_href || '?post=' || new.id`; `meta` troca `parentId` por `replyToId`; o ramo de aviso exige `new.reply_to_id is null`.
6. `public.get_channel_unread_counts`: trocar `p.parent_id is null` por `not p.from_thread`.
7. `private.convert_thread_replies()` (`security definer`, `revoke all from public`): numa só instrução com os gatilhos de update desligados pela própria função (`alter table … disable trigger community_posts_before_update`, `… community_posts_reply_counter`, religar no fim): `update community_posts set reply_to_id = parent_id, parent_id = null, from_thread = true where parent_id is not null`; devolve a contagem.
8. `select private.convert_thread_replies();`
9. Comentário no topo explicando que `parent_id`, `reply_count` e `last_reply_at` ficam só como histórico (como `product_comments`).

- [ ] **Step 4: Aplicar a migration no banco de teste e rodar o SQL de novo**

Run: aplicar `20270105_*.sql`, depois colar `community_rls.sql`.
Expected: termina em `ROLLBACK` sem erro.

- [ ] **Step 5: Commit**

```bash
git add apps/web/supabase/migrations/20270105_community_post_replies.sql apps/web/supabase/tests/community_rls.sql
git commit -m "feat(comunidade): resposta citada no lugar das threads e avisos só leitura"
```

---

### Task 2: Modelo e repositório da comunidade

**Files:**
- Modify: `packages/core/src/models/community.ts`
- Modify: `packages/core/src/repositories/community-repository.ts`
- Modify: `packages/supabase/src/infrastructure/supabase/supabase-community-repository.ts`

**Interfaces:**
- Consumes: colunas da Task 1.
- Produces:
  - `CommunityPost`: remove `parentId`, `replyCount`, `lastReplyAt`; adiciona `replyToId?: string`.
  - `CommunityPostPolicy` comentário: "Quem publica no canal".
  - `CreateCommunityPostInput`: `parentId` → `replyToId?: string`.
  - `CommunityRepository`: remove `listReplies`; adiciona `getPostsByIds(postIds: string[]): Promise<CommunityPost[]>` (até 100 ids, ignora os que a RLS esconde) e `getLastReadAt(channelId: string, userId: string): Promise<Date | undefined>`.

- [ ] **Step 1: Ajustar modelo e interface; mapear `reply_to_id` em `POST_COLUMNS`/`toCommunityPost`; tirar `.is("parent_id", null)` de `listPosts`; implementar os dois métodos novos** (`getLastReadAt` lê `community_channel_reads.last_read_at`).

- [ ] **Step 2: Rodar o typecheck e anotar os erros esperados**

Run: `pnpm typecheck`
Expected: FAIL só em `apps/web/src/components/community/*` (uso de `parentId`, `replyCount`, `listReplies`). Esses erros fecham nas Tasks 3 e 4; não commitar ainda.

---

### Task 3: Regras puras do fluxo

**Files:**
- Create: `apps/web/src/lib/community/feed.ts`
- Test: `apps/web/tests/unit/community-feed.test.ts`

**Interfaces:**
- Consumes: `CommunityPost` (Task 2).
- Produces:
  - `GROUP_WINDOW_MS = 5 * 60_000`
  - `startsGroup(previous: CommunityPost | undefined, post: CommunityPost): boolean`
  - `type QuoteState = { kind: "post"; post: CommunityPost } | { kind: "deleted" } | { kind: "missing" }`
  - `resolveQuote(replyToId: string, known: ReadonlyMap<string, CommunityPost>): QuoteState`
  - `firstUnreadIndex(posts: CommunityPost[], lastReadAt: Date | undefined, userId: string): number` (−1 = nenhuma)
  - `canReply(input: { muted: boolean; postPolicy: CommunityPostPolicy; isOwner: boolean; deleted: boolean }): boolean`
  - `normalizeFocusParam(params: URLSearchParams): string | null` (`post` ou, se ausente, `thread`)

- [ ] **Step 1: Escrever os testes**

```ts
// Regras do fluxo da comunidade estilo Discord (sem banco).
test("agrupa mesmo autor até 5 min e no mesmo dia", () => {
  assert.equal(startsGroup(undefined, post({ at: "2027-01-10T12:00:00Z" })), true);
  assert.equal(startsGroup(post({ at: "12:00" }), post({ at: "12:04:59" })), false);
  assert.equal(startsGroup(post({ at: "12:00" }), post({ at: "12:05:01" })), true);
  assert.equal(startsGroup(post({ author: "a" }), post({ author: "b" })), true);
  assert.equal(startsGroup(post({ at: "2027-01-10T02:59Z" }), post({ at: "2027-01-10T03:01Z" })), true); // virada do dia em SP
  assert.equal(startsGroup(post({}), post({ replyToId: "x" })), true);
  assert.equal(startsGroup(post({ deleted: true }), post({})), true);
});
test("citação: carregada, apagada e ausente", () => {
  // original carregado → post; deletedAt → deleted; fora do mapa → missing
});
test("primeira não lida ignora as minhas e sem leitura não marca nada", () => {
  // lastReadAt undefined → -1; posts meus depois da leitura não contam; índice do primeiro de outro autor após lastReadAt
});
test("canReply bloqueia silenciado, avisos para membro e mensagem apagada", () => {
  // dono em creator_only → true; membro em creator_only → false; muted → false; deleted → false
});
test("link antigo ?thread= vira foco no post", () => {
  // Bug evitado: notificações já entregues apontam para ?thread=<id>.
  assert.equal(normalizeFocusParam(new URLSearchParams("thread=abc")), "abc");
  assert.equal(normalizeFocusParam(new URLSearchParams("post=def&thread=abc")), "def");
  assert.equal(normalizeFocusParam(new URLSearchParams("")), null);
});
```

(`post()` é um helper local do teste que monta um `CommunityPost` com defaults; horários sem data assumem `2027-01-10T…Z`.)

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm --filter @vippin/web test`
Expected: FAIL com "Cannot find module '@/lib/community/feed'".

- [ ] **Step 3: Implementar `feed.ts`** (dia comparado com `isSameDay` de `@/lib/community/format`, que já usa o fuso de São Paulo).

- [ ] **Step 4: Rodar e ver passar**

Run: `pnpm --filter @vippin/web test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/community/feed.ts apps/web/tests/unit/community-feed.test.ts packages/core/src/models/community.ts packages/core/src/repositories/community-repository.ts packages/supabase/src/infrastructure/supabase/supabase-community-repository.ts
git commit -m "feat(comunidade): modelo com resposta citada e regras puras do fluxo"
```

---

### Task 4: UI do chat

**Files:**
- Delete: `apps/web/src/components/community/community-thread.tsx`
- Modify: `community-channel-view.tsx`, `community-post.tsx`, `community-composer.tsx`, `use-post-actions.tsx`
- Create: `apps/web/src/components/community/post-quote.tsx`, `post-actions-bar.tsx`

**Interfaces:**
- Consumes: Task 2 (`getPostsByIds`, `getLastReadAt`, `replyToId`), Task 3 (todas as funções).
- Produces:
  - `CommunityComposer` props: `parentId` → `replyTo?: CommunityPost`, `onCancelReply?: () => void`.
  - `CommunityPostItem` props: remove `inThread`, `onOpenThread`; adiciona `grouped: boolean`, `quote?: QuoteState`, `onReply?: (post) => void`, `onJumpTo?: (postId: string) => void`.
  - `usePostActions`: remove `onOpenThread`.

- [ ] **Step 1: Canal (`community-channel-view.tsx`)**
  - Estado `replyTo: CommunityPost | null`; foco via `normalizeFocusParam`; remove `CommunityThread` e `?thread=` (troca `router.replace` para `?post=`).
  - Mapa `known` = posts carregados + fixados + originais buscados com `getPostsByIds` para `replyToId` ausentes (após cada página).
  - Fluxo: esconde todo post com `deletedAt`; usa `startsGroup` para `grouped`.
  - "Novas mensagens": `getLastReadAt` em paralelo à carga inicial, guardado antes do `markRead`; a linha (texto "Novas mensagens", cor `text-destructive`, filete `bg-destructive`) entra antes de `firstUnreadIndex`; a rolagem inicial vai para ela quando existe.
  - "Ver mais recentes": botão pílula flutuante (`absolute`, acima do composer) quando `!stickToBottom` e chegou post novo de outra pessoa; clique rola ao fim e some.
  - `onJumpTo`: se o post está no DOM, mesma rolagem + destaque do `?post=`; senão carrega anteriores até 5 páginas; não achou → toast "Essa mensagem é antiga demais para abrir aqui."
  - Composer: em `creator_only` para membro não renderiza o campo; mostra `Só {creatorName} publica em #{canal}. Reaja com um emoji.` (`creatorName` vem do contexto; adicionar ao `CommunityContextValue` se faltar).
- [ ] **Step 2: Mensagem (`community-post.tsx` + `post-actions-bar.tsx` + `post-quote.tsx`)**
  - `grouped`: sem avatar e nome; hora curta (`formatPostTime`) na coluna do avatar, visível só no hover/foco.
  - `PostQuote`: avatar `xs`, nome, trecho de 1 linha (`line-clamp-1`, "Imagem" se sem texto); `deleted` → "Mensagem apagada" itálico sem link; `missing` → "Mensagem indisponível".
  - Barra de ações: `absolute -top-4 right-4`, `Card variant="elevated"` pequena, com reagir, responder (se `canReply`) e menu ⋯; visível com `mouse:group-hover/post:opacity-100` e `group-focus-within/post:opacity-100`; transição só de `opacity`.
  - Toque: `onPointerDown` com timer de 400 ms (cancelado em move > 8 px ou `pointerup`) abre `Sheet side="bottom"` com os emojis de `COMMUNITY_REACTIONS`, "Responder" e as ações do menu. Só quando `pointerType === "touch"`.
  - Rodapé: só as reações existentes (sem botão de responder/contador).
- [ ] **Step 3: Composer** — faixa acima do campo "Respondendo a **{nome}**" + botão ✕ (`aria-label="Cancelar resposta"`); Esc com o campo focado cancela; envia `replyToId`; ao responder, foca o campo.
- [ ] **Step 4: Verificar**

Run: `pnpm typecheck && pnpm lint && pnpm --filter @vippin/web test`
Expected: tudo PASS.

Manual (`pnpm dev:web`, conta de membro e de criador, claro e escuro, largura de celular): responder cita e notifica; clicar na citação rola e destaca; mensagens seguidas agrupam; avisos sem campo para o membro; long-press abre o painel; link antigo `?thread=` abre a mensagem.

- [ ] **Step 5: Commit**

```bash
git add -A apps/web/src/components/community
git commit -m "feat(comunidade): chat estilo Discord com resposta citada, agrupamento e ações no hover"
```

---

### Task 5: Banco — preview pública e resumo de "Minhas áreas"

**Files:**
- Create: `apps/web/supabase/migrations/20270106_member_area_preview.sql`
- Create: `apps/web/supabase/migrations/20270107_member_area_summaries.sql`
- Create: `apps/web/supabase/tests/member_area_preview.sql`

**Interfaces:**
- Produces:
  - `public.get_member_area_preview(p_area_id uuid) returns jsonb`, `security definer`, `stable`, `grant execute to anon, authenticated`. Retorno `null` se a área não existe ou não está `active` e o chamador não é o dono. Senão `{ "channels": [{ "name", "description", "postPolicy", "planNames": text[] }] (ordem de position), "events": [{ "id", "title", "startsAt", "durationMinutes", "hasCover", "planNames": text[] }] }` — eventos com `status = 'scheduled'`, `starts_at + duration > now()`, ordem `starts_at`, limite 3. `planNames` vazio = todos os planos.
  - `public.get_my_member_area_summaries() returns table (area_id uuid, unread_count integer, next_event_starts_at timestamptz)`, `security invoker`, só `authenticated`: para cada área em que o usuário tem membership com acesso, soma `get_channel_unread_counts(area_id)` e pega o próximo evento visível pela RLS.

- [ ] **Step 1: Escrever `member_area_preview.sql`** (mesmo formato de `community_rls.sql`): como `anon`, área ativa → 2 canais e só os eventos futuros não cancelados (≤3); a chave `description`/`meet_url` de evento não existe no JSON (`assert not (… ? 'meetUrl')`); área em rascunho → `null` para `anon` e para estranho, JSON para o dono; canal restrito traz o nome do plano. Resumo: membro com 2 posts não lidos de outra pessoa e 1 evento futuro → `(area, 2, starts_at)`; estranho → 0 linhas.
- [ ] **Step 2: Rodar no banco de teste e ver falhar**
Expected: erro "function public.get_member_area_preview(uuid) does not exist".
- [ ] **Step 3: Escrever as duas migrations.**
- [ ] **Step 4: Aplicar e rodar de novo**
Expected: termina em `ROLLBACK` sem erro.
- [ ] **Step 5: Commit**

```bash
git add apps/web/supabase/migrations/20270106_member_area_preview.sql apps/web/supabase/migrations/20270107_member_area_summaries.sql apps/web/supabase/tests/member_area_preview.sql
git commit -m "feat(membros): preview pública da área e resumo de não lidas e próximo evento"
```

---

### Task 6: Regras puras da apresentação e capa pública

**Files:**
- Create: `apps/web/src/lib/member-area/preview.ts`
- Create: `apps/web/src/lib/member-events/public-cover.ts`
- Modify: `apps/web/src/app/api/member-events/[id]/cover/route.ts`
- Test: `apps/web/tests/unit/member-area-preview.test.ts`

**Interfaces:**
- Produces:
  - `interface MemberAreaPreview { channels: { name: string; description?: string; postPolicy: CommunityPostPolicy; planNames: string[] }[]; events: { id: string; title: string; startsAt: Date; durationMinutes: number; hasCover: boolean; planNames: string[] }[] }`
  - `toMemberAreaPreview(raw: unknown): MemberAreaPreview | null` (tolera `null`, campos faltando, datas inválidas descartam o evento)
  - `lowestMonthlyCents(plans: { price_cents: number }[]): number | null`
  - `canServePublicEventCover(input: { status: MemberEventStatus; startsAt: Date; durationMinutes: number; areaStatus: string; hasCover: boolean }, now: Date): boolean`

- [ ] **Step 1: Testes**

```ts
// Regras públicas da apresentação (sem banco).
test("menor preço mensal entre os planos ativos", () => {
  assert.equal(lowestMonthlyCents([{ price_cents: 4990 }, { price_cents: 1990 }]), 1990);
  assert.equal(lowestMonthlyCents([]), null);
});
test("preview tolera null e descarta evento com data inválida", () => {
  assert.equal(toMemberAreaPreview(null), null);
  // evento com startsAt "x" some; canal sem description fica com description undefined
});
test("capa pública só de evento futuro, agendado, com capa, de área ativa", () => {
  // agendado + futuro + active + capa → true
  // em andamento (startsAt passado, ainda dentro da duração) → true
  // terminado, cancelled, área draft ou sem capa → false
});
```

- [ ] **Step 2: Rodar e ver falhar** — `pnpm --filter @vippin/web test` → FAIL (módulo inexistente).
- [ ] **Step 3: Implementar** as três funções. Na rota da capa: tentar `requireMemberEventAccess`; se lançar 401/403, carregar evento e área com o admin client e servir só se `canServePublicEventCover(…, new Date())`; senão 404. Mesmo cache/headers de hoje.
- [ ] **Step 4: Rodar e ver passar** — PASS.
- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/member-area/preview.ts apps/web/src/lib/member-events/public-cover.ts "apps/web/src/app/api/member-events/[id]/cover/route.ts" apps/web/tests/unit/member-area-preview.test.ts
git commit -m "feat(membros): regras da apresentação e capa pública de evento futuro"
```

---

### Task 7: Página de apresentação

**Files:**
- Modify: `apps/web/src/app/[creator]/membros/page.tsx`
- Modify: `apps/web/src/lib/public-page-data.ts` (adicionar `getMemberAreaPreview = cache(async (areaId: string) => …)` chamando a RPC e `toMemberAreaPreview`)
- Create: `apps/web/src/components/member-area/presentation/creator-block.tsx`, `channels-section.tsx`, `events-section.tsx`, `subscribe-cta.tsx` (client: fixo no rodapé no celular quando o título sai da tela, via `IntersectionObserver`; altura reservada com um espaçador `h-20 sm:hidden` no fim da página)

**Interfaces:**
- Consumes: `getMemberAreaPreview`, `MemberAreaPreview`, `lowestMonthlyCents` (Task 6).

- [ ] **Step 1: Montar a página na ordem da spec**: capa grande (`MemberAreaCover`, `rounded-3xl`) → `PageHeader` (título, descrição, ação) → bloco do criador (`UserAvatar`, nome, `@slug`, bio, "Ver perfil") → "O que tem lá dentro" (ícone `Megaphone`/`MessagesSquare`, nome, descrição, "Só no plano {nomes}" com `Lock`) → "Próximos eventos" (capa via rota da capa, data com `formatEventShortDay`/`formatEventTime`, título, plano; seção some sem eventos) → "Planos" (`id="planos"`, cards de hoje) → regras em `<details>` com `<summary>` "Regras da comunidade".
  - Ação do topo: quem pode assinar vê `Assinar a partir de {formatBRL(menor)}/mês` (link `#planos`); membro/dono mantém "Entrar na comunidade" e "Ver agenda"; rascunho não mostra botão de assinar.
  - Nomes de planos juntados com " e " (`"Plano A e Plano B"`), sem "·".
- [ ] **Step 2: Verificar**

Run: `pnpm typecheck && pnpm lint && pnpm build`
Expected: PASS; anotar o tamanho de `/[creator]/membros` no relatório do build (não deve importar Motion).

Manual: visitante, membro e dono; área sem capa, sem eventos e sem canais extras; celular (botão fixo não cobre conteúdo nem pula a página); claro e escuro.

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/[creator]/membros/page.tsx" apps/web/src/lib/public-page-data.ts apps/web/src/components/member-area/presentation
git commit -m "feat(membros): página de apresentação com criador, canais e próximos eventos"
```

---

### Task 8: Destaque de evento (lateral e agenda)

**Files:**
- Create: `apps/web/src/lib/member-events/highlight.ts`
- Test: `apps/web/tests/unit/member-events-highlight.test.ts`
- Create: `apps/web/src/components/community/next-event-card.tsx`
- Modify: `apps/web/src/components/community/community-shell.tsx`, `apps/web/src/components/member-events/member-agenda-view.tsx`

**Interfaces:**
- Produces:
  - `type EventHighlight = { event: MemberEvent; live: boolean } | null`
  - `nextEventHighlight(events: MemberEvent[], now: Date): EventHighlight` — primeiro não terminado/cancelado; `live` quando `getMemberEventPhase` é `"open"` ou `"live"`.
  - `splitTodayEvent(events: MemberEvent[], now: Date): { today: MemberEvent | null; rest: MemberEvent[] }` — `today` = primeiro evento com fase `open`/`live` ou que começa no mesmo dia (fuso de São Paulo).

- [ ] **Step 1: Testes** — `nextEventHighlight([], now)` → `null`; evento 10 min à frente → `live: true`; 2 h à frente → `live: false`; cancelado é pulado. `splitTodayEvent`: evento hoje 23h com `now` às 9h → `today`; amanhã 0h30 em SP → em `rest`.
- [ ] **Step 2: Rodar e ver falhar** — FAIL (módulo inexistente).
- [ ] **Step 3: Implementar** as funções; `NextEventCard` no topo da `ChannelList` (link para a página do evento; com `live`: "Ao vivo agora · Entrar" e ponto `animate-pulse bg-destructive size-2 rounded-full`); a shell carrega `memberEventRepository.listUpcoming(areaId)` uma vez e reavalia com `useNow(30_000)` (já existe em member-events). Agenda: `today` renderizado acima de "Próximos" num `Card variant="surface"` maior; `rest` segue na lista.
- [ ] **Step 4: Rodar e ver passar** — PASS; `pnpm typecheck`.
- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/member-events/highlight.ts apps/web/tests/unit/member-events-highlight.test.ts apps/web/src/components/community/next-event-card.tsx apps/web/src/components/community/community-shell.tsx apps/web/src/components/member-events/member-agenda-view.tsx
git commit -m "feat(membros): próximo evento na lateral e destaque do evento de hoje na agenda"
```

---

### Task 9: Navegação da área e "Minhas áreas"

**Files:**
- Modify: `apps/web/src/components/community/community-shell.tsx`
- Modify: `packages/core/src/models/member-area.ts`, `packages/core/src/repositories/member-area-repository.ts`, `packages/supabase/src/infrastructure/supabase/supabase-member-area-repository.ts`
- Modify: `apps/web/src/components/member-area/my-memberships-list.tsx`

**Interfaces:**
- Consumes: `get_my_member_area_summaries` (Task 5).
- Produces: `interface MemberAreaSummary { areaId: string; unreadCount: number; nextEventStartsAt?: Date }`; `MemberAreaRepository.listMySummaries(): Promise<MemberAreaSummary[]>`.

- [ ] **Step 1: Menu da área** — no topo, o nome da área vira gatilho de `DropdownMenu` (`@vippin/ui`) com "Página da área" (`memberAreaPublicPath`), "Gerenciar assinatura" (`/my-memberships`, oculto para o dono) e "Perfil do criador" (`/@{slug}`). Seta de voltar: `/my-memberships` (membro) ou `/painel/membros` (dono). Na gaveta do celular, os mesmos três links no rodapé no lugar de "Voltar para a área".
- [ ] **Step 2: Repositório** — `listMySummaries` chama a RPC e mapeia.
- [ ] **Step 3: Cartões** — `my-memberships-list.tsx` busca `listMySummaries()` em paralelo a `listMyMemberships` (falha não quebra a lista); por cartão: `{formatUnread(n)} mensagens novas` (singular "1 mensagem nova"; oculto se 0) e `Próximo evento: {formatEventShortDay}, {formatEventTime}` como linhas separadas.
- [ ] **Step 4: Verificar** — `pnpm typecheck && pnpm lint && pnpm --filter @vippin/web test && pnpm build` → PASS. Manual: membro com não lidas vê o número; dono não vê "Gerenciar assinatura"; voltar leva ao lugar certo.
- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/community/community-shell.tsx packages/core/src/models/member-area.ts packages/core/src/repositories/member-area-repository.ts packages/supabase/src/infrastructure/supabase/supabase-member-area-repository.ts apps/web/src/components/member-area/my-memberships-list.tsx
git commit -m "feat(membros): menu da área na comunidade e resumo em Minhas áreas"
```

---

### Task 10: Fechamento

- [ ] **Step 1: Atualizar docs** — em `docs/issue-25-area-de-membros/README.md`, adicionar as migrations `20270105`–`20270107` no mapa; em `CLAUDE.md`, se citar threads da comunidade, trocar por resposta citada.
- [ ] **Step 2: Verificação final**

Run: `pnpm lint && pnpm typecheck && pnpm build && pnpm --filter @vippin/web test`
Expected: tudo PASS. Rodar `community_rls.sql` e `member_area_preview.sql` no banco de teste: terminam em `ROLLBACK` sem erro.

- [ ] **Step 3: Commit e PR** (um PR só, para `develop`)

```bash
git add docs/issue-25-area-de-membros/README.md CLAUDE.md
git commit -m "docs(membros): migrations novas e resposta citada"
```
