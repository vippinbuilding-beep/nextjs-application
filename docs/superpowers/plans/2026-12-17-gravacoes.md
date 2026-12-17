# Gravações da área de membros — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o criador sobe gravações (soltas ou de um evento) na área de membros, edita título, descrição e preço quando quiser; membros assistem de graça, comentam e avaliam; quem é de fora compra a gravação avulsa num checkout Pix de uma tela.

**Architecture:** `recordings` é uma entidade própria da área (`event_id` opcional), com vídeo no bucket privado `recordings` (upload TUS, player por signed URL curta). Acesso = dono, membro ativo da área ou comprador pago (`private.has_recording_access`). A venda copia o desenho do "Me pergunte": tabela `recording_purchases`, cobrança Pix com metadata `recordingPurchaseId`, finalize idempotente chamado pelo webhook e pelo polling, repasse no lote do saque.

**Tech Stack:** Next.js 15 (App Router), React 19, TypeScript, Supabase (Postgres + RLS + Storage), AbacatePay (Pix), `tus-js-client`, testes com `node --test` em `apps/web/tests`.

**Spec:** este documento (seção "Decisões") + `docs/issue-25-area-de-membros/04-gravacoes.md` e `05-venda-avulsa.md`, que ele substitui onde divergirem (lá a gravação era presa a um evento; aqui pode ser solta).

## Decisões

Pedido do dono (17/12): upload de gravações na área de membros, edição de título e descrição, comentários, avaliação, venda avulsa só para quem é de fora (membro não paga), checkout super simples, criador muda descrição e preço quando quiser. Gravação pode ser solta, sem evento.

Calls do Claude (corrigir antes de executar se discordar):

1. **Quem assiste:** dono, membro com assinatura ativa na área (qualquer plano) e quem comprou aquela gravação. Comprar **não** dá acesso a canais, eventos nem link do Meet.
2. **Quem compra:** só usuário logado (a compra precisa ficar presa a uma conta). O login é o mesmo `CheckoutLogin` (Google) dos produtos. Membro e dono não veem "Comprar", veem "Assistir"; o servidor recusa o checkout deles.
3. **Checkout:** uma tela só, na própria página pública da gravação: preço → "Comprar com Pix" → QR + copia e cola → "Pagamento confirmado, assistir". Só Pix (cartão avulso fica fora).
4. **Preço e descrição editáveis a qualquer momento.** Mudança de preço vale para cobranças novas; Pix já gerado mantém o valor dele. Desligar a venda não tira o acesso de quem já comprou.
5. **Publicação:** gravação nasce rascunho; o criador publica quando o vídeo está `ready`. Membros são avisados ao publicar.
6. **Comentários:** lista simples (sem respostas aninhadas), até 2000 caracteres. Comenta quem tem acesso. O autor apaga o próprio; o dono apaga qualquer um (soft delete).
7. **Avaliação:** 1 a 5 estrelas, uma por pessoa (pode mudar), só quem tem acesso e não é o dono. A página pública mostra média e quantidade; os comentários só aparecem para quem tem acesso.
8. **Taxa (D4):** usa `splitAmount` / `validateGrossCoversSaleFees` de `lib/payments/split.ts`, como o "Me pergunte". Telas mostram só o preço.
9. **Reembolso (D6):** manual pela equipe; nada de tela nesta entrega.
10. **Limites:** MP4 até 2 GB; título até 120; descrição até 5000; preço de R$ 5,00 a R$ 5.000,00. Pôr à venda exige dados para receber (`pix_key`).
11. **Pré-requisito de infra (dono do projeto):** Supabase Pro e limite global de Storage ≥ 2 GB. Sem isso o upload real passa de 50 MB e falha; o código fica pronto mesmo assim.

## Divisão do trabalho

| Quem | Branch / worktree | Tasks |
|------|-------------------|-------|
| Claude | `feat/gravacoes` (este) | Task 0 (contrato), revisão de cada frente, merge das duas em `feat/gravacoes`, verificação final |
| Codex | `feat/gravacoes-backend` em `~/Work/nextjs-application-codex-gravacoes` | Tasks B1–B5 (banco, repositórios, rotas, pagamento, testes) |
| agy | `feat/gravacoes-frontend` em `~/Work/nextjs-application-agy-gravacoes` | Tasks F1–F4 (painel, player, comentários/avaliação, página pública + checkout) |

Regra de fronteira: o Codex **não** cria nem edita nada em `apps/web/src/components/**` nem `apps/web/src/app/**/page.tsx|layout.tsx`; o agy **não** edita migrations, `packages/supabase/**`, `apps/web/src/app/api/**` nem `apps/web/src/lib/payments/**`. Os dois só leem o contrato da Task 0; quem precisar mudar o contrato para e avisa no relatório final.

## Global Constraints

- Código, nomes, comentários e rotas de API em inglês; texto de interface em pt-BR; commits em pt-BR no estilo `feat(gravacoes): ...`.
- Siga o `CLAUDE.md` da raiz: repository pattern, RLS + CHECK em toda tabela, service role só no servidor, centavos em `*_cents`, `formatBRL` na borda, `useState` sem zod.
- UI "Espectro 2": `LayoutBackground` + `PageShell`/`PageHeader`/`Section`; `Card` só para painel de compra e formulário; Motion só via `@vippin/ui/lib/motion` e `next/dynamic`; barra de progresso em `scaleX`; tema claro e escuro.
- Migrations com prefixo de data único: `20270108_recordings.sql`, `20270109_recording_engagement.sql`, `20270112_recording_purchases.sql`, `20270113_recording_notification_types.sql`. Se a `develop` já tiver a data, avance para o próximo dia livre.
- Todo bug achado ganha teste em `apps/web/tests` com comentário `// Bug: ...` no topo.
- Antes de cada commit: `pnpm lint && pnpm typecheck` na raiz; `pnpm --filter @vippin/web test` quando mexer em regra pura.
- Nesta máquina: não há `pnpm` no PATH e o Node do sistema é 26 (os testes exigem `--experimental-transform-types`, que só existe no 24). Use `mise exec node@24 -- npx -y pnpm@12.18.0 <comando>`. O `typecheck` via turbo falha com "Exec format error"; rode `mise exec node@24 -- npx tsc --noEmit` dentro de `apps/web` (e de `packages/*` que mudar).

## Review Focus

1. Membro com assinatura vencida (`active_until` no passado ou status diferente de `ativa`) perde o player e passa a ver "Comprar"; quem comprou continua vendo para sempre. → teste SQL em B1 e teste unitário de `resolveRecordingAccess` na Task 0.
2. Webhook e polling chegando ao mesmo tempo liberam a compra uma vez só, e Pix expirado não libera nada. → integração em B4.
3. Criador muda o preço com um Pix pendente aberto: o comprador paga o valor do QR, e o checkout seguinte usa o preço novo (não reaproveita pendente com valor antigo). → integração em B4.
4. Comprador (não membro) tenta ler canais, eventos ou `/api/member-events/[id]/meet` e recebe 403; usuário sem acesso pede `/api/recordings/[id]/media` e recebe 403, sem sessão 401. → integração em B3.
5. Rascunho e gravação `uploading`/`failed` nunca aparecem para membros, na página pública nem no checkout. → teste SQL em B1 e recusa em B4.

---

### Task 0 (Claude): contrato compartilhado

**Files:**
- Create: `packages/core/src/models/recording.ts`
- Create: `packages/core/src/domain/recording.ts`
- Create: `packages/core/src/repositories/recording-repository.ts`
- Create: `apps/web/src/lib/recordings/api-contract.ts`
- Modify: `packages/core/package.json` (exports dos três novos subpaths, se não houver curinga)
- Test: `apps/web/tests/unit/recording-rules.test.ts`

**Produces (usado por todas as tasks):**
- Models: `Recording`, `RecordingStatus`, `RecordingComment`, `RecordingRatingSummary`, `RecordingPurchase`, `RecordingPurchaseStatus`, `RecordingAccess = "owner" | "member" | "buyer" | "none"`.
- Domain: `RECORDING_LIMITS`, `validateRecordingTitle(t): string | null`, `validateRecordingDescription(d): string | null`, `validateRecordingPrice(forSale, priceCents): string | null`, `validateRecordingComment(body): string | null`, `validateRecordingStars(n): string | null`, `resolveRecordingAccess(input): RecordingAccess`, `canBuyRecording(access, recording): BuyCheck`.
- Repository: `RecordingRepository` (interface; Codex implementa em B2).
- API: tipos de request/response de cada rota de `/api/recordings/**` em `api-contract.ts` (o agy chama, o Codex implementa).

- [ ] Escrever `recording-rules.test.ts` cobrindo: título vazio/121 chars recusado; preço 499 e 500001 recusados com venda ligada, `null` aceito com venda desligada; estrelas 0/6/2.5 recusadas; `resolveRecordingAccess` devolve `owner` > `member` > `buyer` > `none` e `none` para membro vencido; `canBuyRecording` recusa `owner`, `member`, `buyer`, rascunho, `status !== "ready"` e `forSale = false`.
- [ ] Rodar `pnpm --filter @vippin/web test` → FAIL (módulo não existe).
- [ ] Implementar os quatro arquivos.
- [ ] Rodar de novo → PASS; `pnpm typecheck` → sem erros.
- [ ] Commit `feat(gravacoes): contrato de modelos, regras e API das gravações`.

### Task B1 (Codex): banco das gravações

**Files:**
- Create: `apps/web/supabase/migrations/20270108_recordings.sql`
- Create: `apps/web/supabase/migrations/20270109_recording_engagement.sql`
- Create: `apps/web/supabase/tests/recordings.sql`
- Modify: `packages/supabase/src/constants/buckets.ts` (`RECORDINGS_BUCKET = "recordings"`)

**Produces:** tabelas `recordings`, `recording_comments`, `recording_ratings`; view/RPC `get_public_recording(p_creator_slug text, p_recording_slug text)`; função `private.has_recording_access(p_recording_id uuid) returns boolean`; bucket `recordings`.

- [ ] `recordings`: colunas do model `Recording` em snake_case (`area_id` not null → `member_areas`, `event_id` nullable unique → `events on delete set null`, `slug` unique por área com o mesmo formato de `events_slug_format`), CHECKs dos limites da Task 0, `status in ('uploading','ready','failed')`, CHECK `not for_sale or (price_cents between 500 and 500000)`, CHECK `not published or status = 'ready'`. Slug por RPC `claim_recording_slug` no padrão de `claim_product_slug`.
- [ ] Bucket privado `recordings` (`file_size_limit = 2147483648`, `allowed_mime_types = '{video/mp4}'`); policy de insert/update só em `{auth.uid()}/...` do dono; nenhum select para `anon`/`authenticated`.
- [ ] `has_recording_access`: dono da área **ou** `private.has_membership_access(area_id)` **ou** `recording_purchases` `paid` do `auth.uid()` (a tabela nasce em B4: criar a função aqui só com dono + membro e recriá-la em `20270110` com a compra).
- [ ] RLS de `recordings`: select para dono e para `has_recording_access` com `published`; escrita só do dono; `for_sale = true` exige `profiles.pix_key` não nulo (trigger, mesmo padrão de `20261228_member_area_publish_payout_details.sql`).
- [ ] `get_public_recording` (`security definer`): devolve só vitrine (título, descrição, capa, duração, preço, `for_sale`, média e total de avaliações, nome e slug do criador) de gravação publicada; nunca `storage_path`.
- [ ] `recording_comments` (`body` ≤ 2000, `deleted_at`) e `recording_ratings` (`stars between 1 and 5`, PK `(recording_id, user_id)`): select/insert para `has_recording_access`; rating proibido ao dono; update/delete do comentário pelo autor; soft delete pelo dono da área. Colunas agregadas `rating_average`, `rating_count`, `comment_count` em `recordings` mantidas por trigger.
- [ ] `supabase/tests/recordings.sql` (termina em `ROLLBACK`): membro vê publicada e não vê rascunho; membro vencido não vê; anon não lê `storage_path`; dono não avalia; estrela 6 recusada; venda sem `pix_key` recusada.
- [ ] Commit `feat(gravacoes): tabelas, bucket e acesso das gravações`.

### Task B2 (Codex): repositório

**Files:**
- Create: `packages/supabase/src/infrastructure/supabase/supabase-recording-repository.ts`
- Modify: `packages/supabase/src/factories/repository-factory.ts` (`recordingRepository`)
- Modify: `packages/supabase/package.json` (export, se preciso)

**Consumes:** `RecordingRepository` (Task 0). **Produces:** `recordingRepository` na factory, com mapeamento `toRecording`, `toRecordingComment`, `toRecordingPurchase`.

- [ ] Implementar todos os métodos da interface com o client recebido no construtor (como `SupabaseAskMeQuestionRepository`).
- [ ] `pnpm typecheck` → sem erros. Commit `feat(gravacoes): repositório Supabase das gravações`.

### Task B3 (Codex): rotas de upload, mídia, edição, comentários e avaliação

**Files (todas em `apps/web/src/app/api/recordings/`):**
- Create: `[id]/upload/route.ts`, `[id]/complete/route.ts`, `[id]/publish/route.ts`, `[id]/media/route.ts`, `[id]/cover/route.ts` (`POST` URL assinada, `GET` 302) — tipos exatos em `apps/web/src/lib/recordings/api-contract.ts`. Criar, editar texto, venda/preço, comentários e avaliação **não** têm rota: vão pelo `recordingRepository` com RLS (B1/B2).
- Create: `apps/web/src/lib/security/media-token.ts` (restaurar de `git show 8f71a1b^:apps/web/src/lib/security/media-token.ts`)
- Create: `apps/web/src/lib/recordings/recordings-server.ts` (checagens de dono/acesso reutilizadas pelas rotas e pelas páginas do agy)
- Test: `apps/web/tests/integration/recordings-access.test.ts`

**Consumes:** contrato de `api-contract.ts`. **Produces:** as rotas exatamente com os tipos do contrato; `getRecordingAccess(recordingId: string, userId: string | null): Promise<RecordingAccess>` e `getRecordingForViewer(creatorSlug: string, recordingSlug: string): Promise<{ recording: Recording; access: RecordingAccess } | null>` em `recordings-server.ts`.

- [ ] Testes de integração (escrever antes): sem sessão → 401 em `media`; usuário sem acesso → 403; membro ativo → 302 com `Cache-Control: private, no-store`; comprador de outra gravação → 403; comprador desta → 302 e 403 em `/api/member-events/[id]/meet`; `complete` com objeto de mime diferente de `video/mp4` ou > 2 GB → 400 e `status = 'failed'`; `publish` de quem não é dono → 403 e de gravação `uploading` → 400; `updateSale` com preço mudado não altera `recording_purchases` pendentes.
- [ ] Rodar `VIPPIN_TEST_DB_REF=… pnpm --filter @vippin/web test:integration` → FAIL.
- [ ] Implementar. `upload` devolve `{ bucket, objectPath, tusEndpoint }` para o TUS direto ao Storage (`/storage/v1/upload/resumable`, sessão do usuário); `complete` confere o objeto com o admin client, marca `ready` e grava `size_bytes`. `media` gera signed URL de 120 s e responde 302. `publish` com `published: true` notifica os membros ativos com `recording_published` (tipo criado em B5).
- [ ] Rodar → PASS. Commit `feat(gravacoes): rotas de upload, player, comentários e avaliação`.

### Task B4 (Codex): compra avulsa

**Files:**
- Create: `apps/web/supabase/migrations/20270112_recording_purchases.sql`
- Create: `apps/web/src/app/api/recordings/[id]/checkout/route.ts`, `apps/web/src/app/api/recordings/purchases/[purchaseId]/status/route.ts`
- Create: `apps/web/src/lib/payments/recording-finalize.ts`
- Modify: `apps/web/src/app/api/webhooks/abacatepay/route.ts` (ou `lib/payments/abacatepay-events.ts`, onde o "Me pergunte" é resolvido), `apps/web/src/app/api/dev/simulate-payment/*`, `apps/web/src/lib/payments/creator-withdraw.ts`, `apps/web/src/lib/payments/retry-failed-payments.ts`
- Test: `apps/web/tests/integration/recording-purchase.test.ts`

**Produces:** `finalizeRecordingPurchase(purchaseId: string): Promise<"paid" | "already_paid" | "not_paid">`; rotas com os tipos do contrato.

- [ ] Migration: `recording_purchases` com as colunas de `05-venda-avulsa.md` §1 (mais `br_code`, `br_code_base64`, `charge_expires_at`, como `ask_me_questions`), índice único parcial `(recording_id, buyer_id) where status = 'paid'`, RLS de leitura para comprador e dono da área, nenhuma escrita pelo browser; recriar `private.has_recording_access` incluindo compra `paid`.
- [ ] Testes (escrever antes): checkout de membro/dono/quem já comprou → 400 com o motivo de `canBuyRecording`; rascunho ou `for_sale = false` → 404; pendente válido com o **mesmo** preço é reaproveitado; pendente com preço antigo é expirado e um novo é criado com o preço atual; webhook + polling simultâneos → uma transição só e uma notificação só; Pix expirado → `not_paid` e sem acesso; compra paga entra no lote do saque do criador e marca `transfer_status`.
- [ ] Rodar → FAIL. Implementar copiando `api/ask-me/[creatorId]/checkout/route.ts` e `lib/payments/ask-me-finalize.ts` (metadata `recordingPurchaseId`, descrição da cobrança `"Gravação — Vippin"`, TTL 1 h).
- [ ] Rodar → PASS. Commit `feat(gravacoes): compra avulsa por Pix com repasse ao criador`.

### Task B5 (Codex): notificações

**Files:**
- Create: `apps/web/supabase/migrations/20270113_recording_notification_types.sql`
- Modify: `packages/core/src/models/notification.ts`

- [ ] Adicionar `recording_published`, `recording_purchase_confirmed`, `recording_sale` ao `NotificationType` e ao CHECK (padrão drop/add de `*_notification*.sql`). Ligar `recording_purchase_confirmed` (comprador) e `recording_sale` (criador) no finalize.
- [ ] `pnpm lint && pnpm typecheck` → limpo. Commit `feat(gravacoes): avisos de publicação e venda de gravação`.

### Task F1 (agy): painel do criador

**Files:**
- Create: `apps/web/src/app/painel/membros/gravacoes/page.tsx`, `novo/page.tsx`, `[id]/page.tsx` (+ `loading.tsx` com `PageSkeleton`)
- Create: `apps/web/src/components/recordings/creator-recordings-panel.tsx`, `recording-form.tsx`, `recording-uploader.tsx`, `recording-sale-fields.tsx`
- Modify: navegação do painel de membros (onde `painel/membros/eventos` é linkado) para incluir "Gravações"
- Modify: `apps/web/package.json` (`tus-js-client`, importado só dentro de `recording-uploader.tsx`, carregado por `next/dynamic`)

**Consumes:** `api-contract.ts`, `RECORDING_LIMITS` e validadores da Task 0.

- [ ] Lista de gravações (título, status em texto — "Enviando", "Pronta", "Falhou" —, rascunho/publicada, preço quando à venda), botão "Nova gravação".
- [ ] Formulário (padrão de `member-event-form.tsx`): título, descrição, capa, evento de origem opcional (select dos eventos da área), bloco "Vender para quem não é membro" com toggle + preço em reais (`parseReaisToCents`), sem taxa nem "você recebe"; sem `pix_key`, mostra `PayoutDetailsNotice` no lugar do toggle. Salvar chama `recordingRepository.update` e `updateSale`; capa por `POST /api/recordings/[id]/cover` + `uploadToSignedUrl`.
- [ ] Uploader TUS: barra em `scaleX`, pausar/retomar, retoma após recarregar (fingerprint do `tus-js-client`), chunk de 6 MB, chama `complete` no fim; recusa no cliente arquivo que não é `video/mp4` ou > 2 GB com a mensagem de `RECORDING_LIMITS`. Guia colapsável "Como gravar" (Meet → baixar do Drive; OBS em MP4 H.264 1080p).
- [ ] Botão "Publicar para os membros" só com status `ready` (`POST /api/recordings/[id]/publish`).
- [ ] `pnpm lint && pnpm typecheck` → limpo; print das três telas em claro e escuro. Commit `feat(gravacoes): painel do criador para subir e editar gravações`.

### Task F2 (agy): player e aba "Gravações" da área

**Files:**
- Create: `apps/web/src/components/recordings/video-player.tsx` (restaurar de `git show 8f71a1b^:apps/web/src/components/products/video-player.tsx`, adaptar para `src = /api/recordings/[id]/media`, carregar com `next/dynamic`)
- Create: `apps/web/src/app/[creator]/membros/(area)/gravacoes/page.tsx`, `[gravacao]/page.tsx`
- Create: `apps/web/src/components/recordings/member-recordings-list.tsx`
- Modify: menu da área (`community-shell` ou equivalente) para incluir "Gravações" ao lado de Comunidade e Agenda

**Consumes:** `getRecordingForViewer` e `recordingRepository.listPublishedByArea` (B2/B3).

- [ ] Lista em grade (capa com canto grande, título, duração e média de estrelas abaixo, sem caixa em volta), mais recentes primeiro.
- [ ] Página da gravação na área: player, título, descrição, e o bloco de F3 abaixo. Sem acesso → redireciona para a página pública (F4).
- [ ] Na agenda, evento passado com gravação publicada mostra "Assistir gravação".
- [ ] Commit `feat(gravacoes): player e aba de gravações na área de membros`.

### Task F3 (agy): comentários e avaliação

**Files:**
- Create: `apps/web/src/components/recordings/recording-comments.tsx`, `recording-rating.tsx`

- [ ] Avaliação: 5 estrelas clicáveis (`interactive-press`), salva com `recordingRepository.rate`, mostra "Sua nota" e a média; escondida para o dono.
- [ ] Comentários: campo + lista (avatar, nome, data relativa, texto), "Apagar" para o autor e para o dono, contador de caracteres a partir de 1800, item novo entra animado e só ele.
- [ ] Estados: vazio ("Seja o primeiro a comentar"), carregando (skeleton), erro com "Tentar de novo".
- [ ] Commit `feat(gravacoes): comentários e avaliação nas gravações`.

### Task F4 (agy): página pública + checkout de uma tela + "Minhas compras"

**Files:**
- Create: `apps/web/src/app/[creator]/gravacoes/[gravacao]/page.tsx` (+ `loading.tsx`, `opengraph-image.tsx` no padrão das outras páginas do criador)
- Create: `apps/web/src/components/recordings/recording-buy-panel.tsx`
- Modify: `apps/web/src/app/my-orders/page.tsx` (seção "Gravações"), `apps/web/src/lib/supabase/middleware.ts` só se uma rota nova precisar de proteção
- Modify: reservar o slug `gravacoes` se `20261210_reserved_product_slugs.sql` exigir (migration é do Codex: pedir no relatório)

**Consumes:** `get_public_recording` via `recordings-server.ts`, `POST /api/recordings/[id]/checkout`, `GET /api/recordings/purchases/[purchaseId]/status`, `PixPaymentPanel`/`use-pix-charge.ts`, `CheckoutLogin`.

- [ ] Página (Server Component): capa, título, descrição, duração, média e total de avaliações, nome do criador; painel de compra em `Card` com o preço e a ação principal amarela.
- [ ] Painel por acesso: `none` deslogado → `CheckoutLogin`; `none` logado → "Comprar com Pix" → QR na mesma tela → ao pagar, troca para o player sem recarregar; `member`/`buyer`/`owner` → player direto; abaixo, link discreto "Seja membro e veja todas as gravações" → `/@slug/membros`.
- [ ] `for_sale = false` e sem acesso → "Esta gravação é só para membros" + link para a área.
- [ ] "Minhas compras" lista as gravações pagas, cada uma abre a página pública (que já mostra o player).
- [ ] Commit `feat(gravacoes): página pública com checkout Pix de uma tela`.

### Task Z (Claude): integração e verificação

- [ ] Revisar cada frente contra este plano (fronteira respeitada, textos pt-BR revisados à mão).
- [ ] Merge `feat/gravacoes-backend` e `feat/gravacoes-frontend` em `feat/gravacoes`; resolver conflitos.
- [ ] `pnpm lint && pnpm typecheck && pnpm build` na raiz; conferir tamanho das rotas novas no build.
- [ ] `pnpm --filter @vippin/web test`; integração só com `VIPPIN_TEST_DB_REF` do banco de teste.
- [ ] Atualizar `docs/issue-25-area-de-membros/README.md` (mapa de migrations, PRs 4 e 5 substituídos por este plano).
- [ ] Push e PR só quando o dono pedir.
