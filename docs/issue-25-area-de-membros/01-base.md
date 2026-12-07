# 01. Base: área, planos e memberships

**Objetivo:** o criador cria a área e os planos, adiciona/remove membros à mão,
e toda regra de acesso passa a ler de `memberships`. Página pública dos planos
com "Em breve".

Branch: `feat/area-de-membros-base`.

## O que mudou em relação ao plano

- **Escrita de memberships via Route Handler**, não RPC: o projeto tirou as
  RPCs `security definer` do schema público (`20260729_remove_public_security_definer_rpcs.sql`).
  Achar usuário por e-mail/@ exige ler `profiles` de quem não tem perfil
  público, então `/api/member-area/members` usa a service role **depois** de
  confirmar que o chamador é o dono da área. `memberships` não tem policy de
  escrita para o browser.
- **`has_membership_access` fica em `private`** (padrão de
  `private.user_has_product_access`), só para as policies das próximas tabelas.
- **Reserva de slug** no gerador TS (`claimProductSlug` em
  `lib/profile/slug-server.ts`) + CHECK `products_slug_not_reserved` (`not valid`).
  O `claim_product_slug` SQL já não existe.
- **Rota do membro:** `/my-memberships` (segue `/my-orders`, `/my-questions`),
  exibida como "Minhas áreas de membros".
- **Sem a casca da comunidade** neste PR: "Minhas áreas" leva à página da área
  (`/@slug/membros`). A rota da comunidade entra no PR 2.
- **E-mail mascarado** na lista de membros do criador (`jo***@gmail.com`), para
  não expor o e-mail de quem foi adicionado pelo @.
- **Reativar membro** ("Devolver acesso") pelo `PATCH`, já que o e-mail aparece
  mascarado e o criador pode não ter como digitar de novo.

## Feito

### Banco
- [x] `20261205_member_areas.sql`: tabela (uma por criador, `draft`/`active`),
      CHECKs, RLS (público lê `active`, dono lê/escreve; sem delete), bucket
      privado `member-areas` (5 MB, só imagem) com escrita por pasta.
- [x] `20261206_member_plans.sql`: tabela, CHECKs (nome 2–60, preço
      R$ 5–1.000, benefícios ≤ 2000), limite de 5 planos ativos (trigger),
      plano não muda de área, RLS.
- [x] `20261207_memberships.sql`: tabela, status `ativa`/`cancelada`/`expirada`,
      `active_until`, `source = manual`, consistência plano/área, criador não
      vira membro, RLS de leitura (membro ou dono), `private.has_membership_access`.
- [x] `20261208_reserved_product_slugs.sql`.

### Core / Supabase
- [x] `@vippin/core/models/member-area`, `@vippin/core/domain/member-area`
      (limites, `isMembershipActive`, `parseMemberIdentifier`, validações).
- [x] `@vippin/core/repositories/member-area-repository` +
      `SupabaseMemberAreaRepository`, registrado como `memberAreaRepository`.
- [x] `MEMBER_AREAS_BUCKET`.

### Rotas
- [x] `GET/POST /api/member-area/members`, `PATCH/DELETE /api/member-area/members/[id]`
      (`lib/member-area/members-server.ts`).
- [x] `POST /api/member-areas/[id]/upload-url`, `GET /api/member-areas/[id]/cover`.

### UI
- [x] `/painel/membros`: estado vazio, formulário (capa, nome, descrição,
      regras), publicar/tirar do ar (exige plano ativo), planos (criar, editar,
      arquivar, reativar), membros (adicionar por e-mail/@, trocar plano,
      remover com confirmação, devolver acesso, filtro ativos/removidos).
- [x] Item "Área de membros" e "Minhas áreas" na sidebar do criador; título
      no shell; atalho na home do consumidor.
- [x] `/@slug/membros` (server): capa, descrição, planos com "Assinar (em
      breve)", "Seu plano" para membro, regras, aviso de rascunho para o dono,
      metadata/OG.
- [x] Botão "Área de membros" no perfil público quando publicada.
- [x] `/my-memberships` (protegida, no `robots` disallow).

### Testes
- [x] `apps/web/supabase/tests/member_area_rls.sql` (rodar no SQL Editor; termina em `rollback`).

## Falta antes do merge

- [ ] `supabase db push` num projeto de teste e rodar `supabase/tests/member_area_rls.sql`.
- [ ] Teste manual: criar área → plano → publicar → adicionar por e-mail e por
      @ → membro vê em "Minhas áreas" → remover → some → devolver acesso.
- [ ] Conferir claro/escuro e celular em `/painel/membros` e `/@slug/membros`.
- [ ] Conferir se já existe produto com slug `membros`/`eventos` no banco de produção
      (`select creator_id, slug from products where slug in ('membros','eventos')`).
