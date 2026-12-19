# 02. Comunidade (estilo Discord, só texto e mídia)

**Objetivo:** canais, posts com imagens/links, threads, reações, @menções,
tempo real, não lidas e moderação. Tudo protegido por RLS via
`has_membership_access`.

Branch: `feat/area-de-membros-comunidade`.

## O que mudou em relação ao plano

- **Migrations renumeradas** (`20261211`–`20261215`): as do PR 1 viraram
  `20261207`–`20261210` no merge.
- **Rota:** `/@slug/membros/comunidade/[canal]` (dentro do perfil do criador,
  sem reservar slug novo). Notificação leva a `?post=` (rola até o post) ou
  `?thread=` (abre a thread).
- **Silenciar = `memberships.muted_until`** (entrou em `20261212`, a policy de
  insert do post depende dela). Opções: 24 h, 7 dias, "até eu desfazer"
  (data a 100 anos). O criador tira o silêncio na lista de membros do painel.
- **Apagar = lápide:** o trigger limpa corpo, anexos e menções. Assim o
  UPDATE chega a todos pelo Realtime (com RLS o Realtime só entrega linhas
  legíveis) e o conteúdo apagado não vaza no payload. Lápide sem respostas
  some da lista; com respostas, mostra "Mensagem apagada" e a thread.
- **Quem muda o quê** fica num trigger `before update` (autor edita texto,
  autor/dono apagam, só o dono fixa, contadores só pelos triggers internos).
- **Autores e `@`** vêm de `GET /api/community/[areaId]/people` (service role
  depois de checar acesso): perfil de consumidor não é público.
- **Reações sem Realtime** (DELETE com RLS não filtra no Realtime). A contagem
  atualiza ao reagir e ao recarregar.
- **Não lidas** contam só posts do canal (não respostas) e param em 100
  ("99+"). Sem leitura registrada, contam a partir da entrada na área.
- **Canais padrão** por trigger `after insert` em `member_areas` (+ backfill
  das áreas do PR 1), não "ao ativar".
- **Sem `link_preview`** neste PR: links viram `<a>` no texto.
- **Moderação a partir do post** por `POST /api/community/[areaId]/moderation`
  (acha a membership pelo `userId`); `PATCH /api/member-area/members/[id]`
  aceita `mutedUntil`.
- **Ordem dos canais** com botões subir/descer + `useFlipList` (sem arrastar).

## Feito

### Banco
- [x] `20261211_community_channels.sql`: canais (nome slug ≤ 32, descrição
      ≤ 200, `post_policy`, `plan_ids` da mesma área, até 30), RLS (lê com
      `has_membership_access(area, plan_ids)`, escreve só o dono),
      `private.user_has_membership_access` e `private.is_member_area_owner`,
      #avisos/#geral padrão.
- [x] `20261212_community_posts.sql`: posts (corpo ≤ 4000, até 10 anexos na
      pasta do autor, menções filtradas por acesso, um nível de thread,
      `reply_count`), `private.can_post_in_community` (canal, `creator_only`
      só em thread, silenciado), lápide, Realtime, bucket `community` (10 MB).
- [x] `20261213_community_reactions.sql`: 6 emojis fixos, RLS.
- [x] `20261214_community_reads.sql`: leituras + `get_channel_unread_counts`
      (`security invoker`).
- [x] `20261215_community_notifications.sql`: `community_mention`,
      `community_reply`, `community_announcement` (aviso em lote).

### Core / Supabase
- [x] `@vippin/core/models/community`, `@vippin/core/domain/community`
      (limites D7, emojis, `normalizeChannelName`, silenciar).
- [x] `CommunityRepository` + `SupabaseCommunityRepository` (`communityRepository`).
- [x] `Membership.mutedUntil`; `memberAreaRepository.setMemberMute`.
- [x] `lib/community/realtime.ts` (canal por área, INSERT + UPDATE).

### Rotas
- [x] `GET /api/community/[areaId]/people` (`?ids=` / `?q=`).
- [x] `POST /api/community/[areaId]/moderation`.
- [x] `POST /api/community/upload-url`, `GET /api/community/attachments?path=`.

### UI
- [x] `Sheet` em `@vippin/ui/sheet` (gaveta de canais e thread).
- [x] Casca com canais + badges de não lidas, gaveta no celular, sininho.
- [x] Canal: posts paginados ("Carregar anteriores" mantendo a posição),
      separador de dia, fixados, reações, imagens, links, menções,
      editar/apagar, menu do criador (fixar, silenciar, remover).
- [x] Campo de mensagem: Enter envia (Shift+Enter quebra; no toque, Enter
      quebra), anexos com prévia e upload na hora, colar imagem, `@` com
      autocomplete por teclado.
- [x] Thread em painel lateral com Realtime.
- [x] Só itens novos animam (CSS); nada anima no carregamento.
- [x] Painel: seção "Canais" (`#canais`), "Abrir comunidade", silêncio na
      lista de membros.
- [x] "Entrar na comunidade" na página dos planos (membro e dono) e "Minhas
      áreas" leva direto à comunidade.

### Testes
- [x] `apps/web/supabase/tests/community_rls.sql` (rodar no SQL Editor; termina em `rollback`).

## Falta antes do merge

- [x] Ensaio no projeto de dev (migrations + `community_rls.sql` + `member_area_rls.sql` numa transação com rollback): tudo passou em 29/11
- [ ] Teste manual com duas contas (membro A e B) e o criador:
  - [ ] Membro vê só os canais do seu plano; não membro vê "Só para membros".
  - [ ] Post novo aparece em tempo real para o outro membro com o canal aberto.
  - [ ] Criador apaga o post e ele some para todos (realtime UPDATE).
  - [ ] Membro não posta em `#avisos` (responde na thread); silenciado não posta.
  - [ ] Menção, resposta e aviso chegam no sininho e o link abre o post/thread.
  - [ ] Não lidas aparecem em outro canal e zeram ao abrir.
  - [ ] Imagem: upload, exibição e 404 para quem não tem acesso.
- [ ] Conferir claro/escuro e celular (gaveta, thread, campo com teclado aberto).
