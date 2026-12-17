# Issue #25: Área de membros (comunidade paga com eventos gravados)

Plano de implementação da issue
[#25](https://github.com/vippinbuilding-beep/nextjs-application/issues/25).
Cada arquivo desta pasta é **um PR** (entregas sugeridas na issue), na ordem em
que devem sair. Marque os checkboxes conforme avançar.

| # | Arquivo | Entrega | Depende de |
|---|---------|---------|------------|
| 0 | [00-decisoes.md](00-decisoes.md) | Decisões em aberto (D1–D7) a fechar antes/durante | — |
| 1 | [01-base.md](01-base.md) | Área, planos, `memberships`, adição manual, `has_membership_access` | — |
| 2 | [02-comunidade.md](02-comunidade.md) | Canais, posts, threads, reações, menções, realtime, moderação | 1 |
| 3 | [03-eventos.md](03-eventos.md) | Eventos, agenda, link do Meet controlado, lembretes, `.ics` | 1 |
| 4 | [04-gravacoes.md](04-gravacoes.md) | Upload TUS, bucket privado, player restaurado, replay | 3 |
| 5 | [05-venda-avulsa.md](05-venda-avulsa.md) | Página pública do evento, Pix, "Minhas compras", CTA | 4 |
| 6 | [06-testes-e-aceite.md](06-testes-e-aceite.md) | Testes de RLS e roteiro dos critérios de aceite | todos |
| 7 | [07-assinatura-cartao.md](07-assinatura-cartao.md) | Assinatura mensal e anual no cartão, pelas assinaturas nativas da AbacatePay (base: issue #43) | 1 + liberação de assinaturas |
| 8 | [08-assinatura-pix.md](08-assinatura-pix.md) | Pix Automático na mesma assinatura do 7 | 7 + liberação do Pix Automático |

PRs 2 e 3 podem andar em paralelo depois do 1.

## Fora do escopo (não implementar)

- ~~Assinatura / cobrança recorrente~~: retomada nos PRs 7 (cartão, issue #43) e 8 (Pix Automático) (D1).
- Voz, vídeo ao vivo na plataforma, DMs, cargos personalizados, app nativo,
  cupons, teste grátis.
- Textos de taxa ou `CreatorPayoutPreview` nas telas de plano e gravação.

## Padrões do repo que esta feature reaproveita

- **Repository pattern**: model em `packages/core/src/models/*`, interface em
  `packages/core/src/repositories/*`, implementação em
  `packages/supabase/src/infrastructure/supabase/*`, registro em
  `packages/supabase/src/factories/repository-factory.ts`.
- **Pagamento avulso com tabela própria**: o "Me pergunte" é o modelo a copiar
  (tabela própria com `abacate_charge_id`, `transfer_status`, metadata
  `askMeQuestionId` na cobrança, `finalizeAskMeQuestion` chamado pelo webhook
  `api/webhooks/abacatepay/route.ts`, lote incluído em
  `lib/payments/creator-withdraw.ts`). A gravação avulsa segue o mesmo desenho
  com `recordingPurchaseId`.
- **Realtime**: `apps/web/src/lib/notifications/realtime.ts` (canal compartilhado
  por chave + `Set` de listeners).
- **Notificações**: `NotificationType` em `packages/core/src/models/notification.ts`
  + CHECK do tipo na tabela `notifications` (ver migrations
  `*_notification*.sql` para o padrão de "drop/add constraint").
- **Mídia privada**: base removida no commit `8f71a1b`
  (`components/products/video-player.tsx`, `api/products/[id]/media/route.ts`,
  `lib/security/media-token.ts`). Restaurar com
  `git show 8f71a1b^:apps/web/src/<arquivo>`.
- **Rotas**: `PROTECTED_PREFIXES` / `CREATOR_ONLY_PREFIXES` em
  `apps/web/src/lib/supabase/middleware.ts`. Painel do criador em
  `apps/web/src/app/painel/*` com `creator-sidebar.tsx`.

## Mapa de migrations (prefixo de data único)

As do PR 1 foram renumeradas no merge (conflito com `20261205`/`06` da develop).

| Arquivo | PR |
|---------|----|
| `20261207_member_areas.sql` | 1 ✅ |
| `20261208_member_plans.sql` | 1 ✅ |
| `20261209_memberships.sql` (+ `has_membership_access`) | 1 ✅ |
| `20261210_reserved_product_slugs.sql` (reserva `membros`, `eventos`) | 1 ✅ |
| `20261211_community_channels.sql` | 2 ✅ |
| `20261212_community_posts.sql` (+ `memberships.muted_until`, bucket `community`) | 2 ✅ |
| `20261213_community_reactions.sql` | 2 ✅ |
| `20261214_community_reads.sql` | 2 ✅ |
| `20261215_community_notifications.sql` | 2 ✅ |
| `20261216_platform_sale_notification.sql` (develop, PR #40) | — |
| `20261217_events.sql` | 3 |
| `20261218_event_notification_types.sql` | 3 |
| `20261219_member_plan_billing.sql` (preço anual, produtos da AbacatePay) | 7a ✅ |
| `20261220_member_subscriptions.sql` (assinaturas, cobranças, caixa de webhooks) | 7a ✅ |
| `20261221_membership_billing_notification_types.sql` | 7a ✅ |
| `20270105_community_post_replies.sql` (`reply_to_id`, threads convertidas em resposta citada, avisos só leitura) | comunidade ✅ |
| `20270106_member_area_preview.sql` (`get_member_area_preview`) | apresentação ✅ |
| `20270107_member_area_summaries.sql` (`get_my_member_area_summaries`) | apresentação ✅ |
| próxima data livre: `…_event_recordings.sql` (+ bucket `recordings`) | 4 |
| a seguinte: `…_recording_purchases.sql` | 5 |

Se as datas já estiverem ocupadas quando o PR sair, avance para o próximo dia
livre — nunca dois arquivos com o mesmo `YYYYMMDD`. Confira a `develop` antes
de abrir o PR.

## Antes de cada PR

```bash
pnpm lint
pnpm typecheck
pnpm build   # conferir tamanho das rotas novas (Motion só via next/dynamic)
```
