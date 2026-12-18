# Redesign da área de membros — Plano

> **Para agentes:** siga as tasks da sua frente na ordem, com checkbox (`- [ ]`). Leia o `CLAUDE.md` da raiz antes de começar.

**Objetivo:** reformar o visual da área de membros (`apps/web/src/app/[creator]/membros/(area)`) seguindo as duas referências do dono, com a paleta delas. **Só visual:** nada de banco, migração, rota de API ou repositório novo.

**Referências (abra as imagens):**
- Casca + início: `docs/superpowers/specs/assets/2026-12-18-member-area-reference-shell.png`
- Página do vídeo: `docs/superpowers/specs/assets/2026-12-18-member-area-reference-video.png`

As imagens são **referência de aspecto**. Não é curso: são vídeos da área. Tudo que nelas depende de dado que não existe (módulos, "Módulo 3 · Aula 4", progresso, "Continuar de onde parou", "Marcar como feita", "Assistindo 45%", "Online agora", número de membros, busca) **fica de fora**. Não invente dado falso nem mock na tela.

## Decisões (dono, 18/12)

1. Reformar o que existe (não criar casca paralela). Começar só pelo visual; módulos, progresso e presença ficam para depois.
2. Mesma paleta das referências.

## Calls do Claude (o dono pode corrigir)

1. **Paleta só dentro da área**, como exceção ao Espectro 2 registrada no `CLAUDE.md`. Tokens prontos em `packages/ui/src/styles/globals.css` (bloco `.member-area`): fundo `#0A0A0B`, colunas `#121214` (`bg-sidebar`), cards `#1A1A1D` (`bg-card`), amarelo `#FFE502` (`bg-primary`), vermelho ao vivo `#FF453A` (`bg-member-live`, `text-member-live`) e seis gradientes (`bg-member-gradient-1..6`).
2. **Área sempre escura.** A raiz da casca leva `className="dark member-area"`; enquanto a área está aberta, a casca também põe `dark member-area` no `<html>` (para Popover, Sheet e Dialog, que vão para o `body`) e restaura as classes que estavam lá ao sair.
3. **Tipografia do Espectro 2 continua valendo:** sem rótulos em caixa alta e sem metadados colados com "·" (a referência usa; aqui não). Títulos `font-semibold`, Geist.
4. **Arte do vídeo:** capa quando existe (`RecordingCover`); sem capa, gradiente estável por vídeo (`memberGradientClass(recording.id)` de `@/lib/member-area/look`). Texto em cima de gradiente ou capa só com uma camada escura por baixo para garantir 4.5:1.
5. **Navegação em pílula no topo:** Início (= `/videos`), Comunidade (primeiro canal), Agenda e Vagas (se ligada). Sem busca.
6. **Página do vídeo é rota de foco** (`isMemberFocusRoute`): a casca esconde as três colunas e o cabeçalho; a página ocupa a largura toda e tem a própria barra de topo.
7. **Movimento:** só CSS (`interactive-lift`, `interactive-press`, `transition-colors`). Nada de Motion novo, nada de animação de entrada no carregamento.

## Contrato (já feito, Task 0, Claude)

- `packages/ui/src/styles/globals.css`: bloco `.member-area`, utilitários `bg-member-gradient-1..6`, cor `member-live`.
- `apps/web/src/lib/member-area/look.ts`: `MEMBER_GRADIENT_CLASSES`, `memberGradientClass(seed)`, `isMemberFocusRoute(pathname, creatorSlug)`. Testes em `apps/web/tests/unit/member-area-look.test.ts`.
- Quem precisar mudar o contrato **para** e explica no relatório final.

## Divisão do trabalho

| Quem | Branch / worktree | Tasks |
|------|-------------------|-------|
| Claude | `feat/member-area-redesign` em `~/Work/nextjs-application-claude-member-design` | Task 0, revisão, merge das duas frentes, prints e verificação final |
| Codex | `feat/member-area-redesign-shell` em `~/Work/nextjs-application-codex-member-design` | Tasks S1–S4 (casca) |
| agy | `feat/member-area-redesign-videos` em `~/Work/nextjs-application-agy-member-design` | Tasks V1–V3 (início e página do vídeo) |

**Fronteira:**
- Codex só mexe em `apps/web/src/components/community/community-shell.tsx`, `next-event-card.tsx` e arquivos novos em `apps/web/src/components/community/shell/`.
- agy só mexe em `apps/web/src/components/recordings/member-recordings-list.tsx`, `member-recording-view.tsx`, arquivos novos `apps/web/src/components/recordings/member-*.tsx` e, se precisar, nas duas `page.tsx`/`loading.tsx` de `app/[creator]/membros/(area)/videos`.
- Ninguém mexe em `packages/**`, `app/api/**`, migrations nem em `look.ts`.

## Frente Codex: casca (referência `...-reference-shell.png`)

### Task S1: tema escuro da área
- [ ] Raiz da casca com `dark member-area`. Efeito que adiciona as duas classes ao `<html>` ao montar e devolve o estado anterior ao desmontar (se o `<html>` já tinha `dark`, não remove).
- [ ] As telas de erro e "Só para membros" da casca também ficam escuras.

### Task S2: três colunas no desktop (`lg` e acima)
- [ ] **Faixa das áreas (~64 px, `bg-background`)**: áreas de que o usuário participa (`memberAreaRepository.listMyMemberships(userId)`), cada uma como quadrado arredondado com as iniciais sobre `memberGradientClass(area.id)` e link para `communityPath(slug, ...)` ou `memberRecordingsListPath(slug)`. A área atual fica marcada (barra à esquerda + anel). Bolinha vermelha (`bg-member-live`) se `listMySummaries()` der `unreadCount > 0`. Se o usuário é dono, a área atual entra mesmo sem membership. No fim, botão "+" com link para `/explorar` (aria-label "Encontrar áreas"). Topo da faixa: logo do app (`SiteLogo` de `components/ui`, se couber) com link para `/`. Falhou a busca: a faixa mostra só a área atual.
- [ ] **Coluna esquerda (~240 px, `bg-sidebar`)**: nome da área (o `AreaMenu` de hoje) e o nome do criador embaixo. Seção "Comunidade" com os canais como `# nome` (`Hash` do lucide), não lidas em pílula vermelha, cadeado do dono mantido. Engrenagem do dono mantida.
- [ ] **Centro**: barra de navegação em pílula centralizada no topo (Início, Comunidade, Agenda, Vagas), ativa em pílula clara (`bg-secondary text-secondary-foreground`), e o `children` embaixo com rolagem própria.
- [ ] **Coluna direita (~300 px, `bg-sidebar`, só `xl` e acima)**: topo com avatar do usuário (`UserAvatar` de `components/ui`), "Oi, {primeiro nome}" e `NotificationBell`. Card "Próxima live" (`bg-card`, `rounded-3xl`): bolinha vermelha + "Próxima live" (ou "Ao vivo agora" quando estiver acontecendo), título, criador e data, botão "Me lembra" que leva à página do evento (`memberAgendaPath` + id, onde já tem o .ics). Embaixo, "Depois" com até 3 eventos seguintes (título + dia). Sem eventos: "Nenhuma live marcada" em texto discreto. Reaproveite `nextEventHighlight` e o que der do `NextEventCard`.

### Task S3: celular e tablet (abaixo de `lg`)
- [ ] Cabeçalho fino com menu, nome da área e sino; a navegação em pílula logo abaixo, rolando na horizontal se não couber.
- [ ] O `Sheet` da esquerda leva a faixa das áreas (em linha no topo) e a coluna esquerda; o card da próxima live vai no topo do sheet. Entre `lg` e `xl` a próxima live fica no topo da coluna esquerda.

### Task S4: rota de foco e acabamento
- [ ] Em `isMemberFocusRoute(pathname, creatorSlug)`: sem faixa, colunas nem cabeçalho; só `children` em tela cheia (o contexto continua igual).
- [ ] Nada de quebrar: redirecionamento para o primeiro canal, não lidas em tempo real, "Só para membros", login, links "Página da área" e "Gerenciar assinatura".
- [ ] Alvos de toque ≥ 40 px, foco visível (`focus-visible:ring-4 ring-ring/30`), `aria-current` nos ativos.

## Frente agy: vídeos (referências `...-reference-shell.png`, centro, e `...-reference-video.png`)

### Task V1: arte do vídeo
- [ ] Componente `member-video-art.tsx`: 16:9, `rounded-2xl`, capa (`RecordingCover`) quando `coverPath`, senão `memberGradientClass(recording.id)` com o círculo grande translúcido da referência (pseudo-elemento ou `span` com borda branca a ~15% de opacidade). Prop opcional para título sobreposto no canto inferior esquerdo, com degradê escuro embaixo do texto.

### Task V2: Início (`/videos`, `MemberRecordingsList`)
- [ ] **Destaque** (`rounded-3xl`, ~320 px de altura no desktop): o vídeo mais recente. Arte de fundo com o lado esquerdo escurecido; por cima, duração, título grande (h1, 40–56 px), descrição em até 2 linhas, botão pílula branco "Assistir" (ícone play) e botão translúcido "Todos os vídeos" (rola até a grade). Com mouse, passar o mouse num card das fileiras troca o destaque para aquele vídeo (troca de estado com `transition-opacity`; no toque não muda); texto discreto à direita do título da fileira: "Passe o mouse num vídeo pra ver o destaque".
- [ ] **Fileiras** com rolagem horizontal (`snap-x`), cards de ~260 px com `member-video-art` e título sobreposto; embaixo, duração e nota. Fileiras: "Vídeos novos" (todos, mais recente primeiro, até 10) e "Mais bem avaliados" (só se houver 3+ com nota, ordenados pela média). Tag no canto do card: "Novo" para publicados nos últimos 7 dias.
- [ ] **Todos os vídeos**: grade com os mesmos cards (o que existe hoje, reestilizado).
- [ ] Botão "Novo vídeo" do dono mantido. Estado vazio e erro mantidos, no visual novo.

### Task V3: página do vídeo (`MemberRecordingView`, rota de foco)
- [ ] **Barra de topo**: botão pílula "Voltar pro início" (`ArrowLeft`, para `memberRecordingsListPath`) + trilha "Nome da área / título do vídeo" (link na área). À direita, "Vídeo N de M" (posição na lista publicada) e o botão "Editar" do dono.
- [ ] **Duas colunas no `lg`+**: à esquerda o player (`RecordingVideoPlayer`, `rounded-3xl`, sem mexer na lógica do player), título (h1), linha com avatar do criador + "com {criador}" + duração; à direita do título, nada de "Marcar como feita".
- [ ] **Abas** em linha (Sobre, Comentários (n), Avaliação), com sublinhado na ativa: Sobre = descrição; Comentários = `RecordingComments`; Avaliação = `RecordingRating`. Use o `Tabs` de `@vippin/ui` se existir; senão botões com `role="tab"`.
- [ ] **Coluna direita (~340 px, `bg-sidebar`, rola sozinha)**: "Mais vídeos de {área}" com a lista publicada (`recordingRepository.listPublishedByArea(recording.areaId)`): miniatura 16:9 pequena (`member-video-art`), título em 2 linhas e duração; o atual destacado em `bg-card` com "Assistindo agora". No celular a lista vai para baixo das abas.
- [ ] A página precisa do nome da área: pegue de `useCommunity()` (o contexto continua disponível na rota de foco).

## Verificação (cada frente, antes do relatório)

```bash
cd apps/web
mise exec node@24 -- npx -y pnpm@12.18.0 test     # unit
npx tsc --noEmit
npx next lint --dir src/components
```

Commite na sua branch com mensagens em pt-BR no padrão `feat(membros): ...`. **Não faça push.** No relatório final: arquivos mudados, o que ficou de fora e por quê, e qualquer dúvida.

## Depois (Claude)

Merge das duas frentes em `feat/member-area-redesign`, `pnpm dev:web`, prints no Chrome (desktop e celular) comparando com as referências, ajustes finos e veredito para o dono. Push e PR só quando o dono pedir.

---

# Fase 2 — Backend e encaixe (dono, 18/12: "faz o backend de toda essa estrutura, incluindo o criador poder agendar")

**Calls do Claude (o dono pode corrigir):**
1. **Continuar assistindo** (não é curso, então sem módulos): cada membro tem a posição salva por vídeo. O Início ganha a fileira "Continuar assistindo", os cards e a lista da página do vídeo mostram a barra de progresso e "Assistindo 45%", e o player retoma de onde parou. Visto = 90%+.
2. **Online agora** na coluna da direita: Realtime Presence em canal privado da área, sem tabela. Mostra foto, nome e o que a pessoa está fazendo ("vendo {vídeo}", "em #geral", "na agenda"). Só dono e membros ativos entram no canal.
3. **Número de membros** embaixo do nome da área, com o total da aba Membros.
4. **Criador agenda pela própria agenda:** o "+" e o clique num dia vazio do calendário (só o dono) abrem um diálogo com o formulário de evento que já existe, com a data preenchida (19h no fuso de Brasília). Salvou, o calendário atualiza na hora, sem sair da área. O calendário busca o mês visível com `listInRange`, sem depender do limite de `listPast`.
5. Fora: módulos, "Marcar como feita" manual, busca global.

**Contrato (Task 0 da fase 2, Claude, já no branch):**
- `RecordingProgress` (`@vippin/core/models/recording`), `CommunityPresenceMember` (`@vippin/core/models/community`).
- `recordingRepository.listMyProgress(areaId)` e `saveProgress(recordingId, positionSeconds, durationSeconds)`.
- `memberEventRepository.listInRange(areaId, from, to)`.
- `@vippin/core/domain/recording-progress`: `PROGRESS_SAVE_INTERVAL_MS`, `PROGRESS_COMPLETED_RATIO`, `PROGRESS_MIN_SECONDS`, `progressPercent`, `resumePosition`.
- `apps/web/src/lib/community/presence.ts`: `subscribeToAreaPresence(areaId, me, listener)` → `{ unsubscribe, updateActivity }`.
- Tudo isso hoje é stub: as funções lançam "not implemented" e a presença não faz nada. O Codex implementa sem mudar as assinaturas. Se precisar mudar alguma, para e explica.

| Quem | Branch / worktree | Tasks |
|------|-------------------|-------|
| Codex | `feat/member-area-backend` em `~/Work/nextjs-application-codex-member-design` | B1–B4 |
| agy | `feat/member-area-wiring` em `~/Work/nextjs-application-agy-member-design` | W1–W4 |

**Fronteira:** o Codex mexe em migrations, `packages/**`, `apps/web/src/app/api/**`, `apps/web/src/lib/community/presence.ts`, `apps/web/src/lib/member-events/**` (fora de `calendar.ts`) e `apps/web/tests/**`. O agy mexe só em `apps/web/src/components/**` e `apps/web/src/hooks/**`, e não muda o contrato.

## Frente Codex: backend

### B1: progresso dos vídeos
- [ ] Migration `apps/web/supabase/migrations/20270124_recording_progress.sql`: tabela `recording_progress` (`user_id`, `recording_id`, `position_seconds` ≥ 0, `duration_seconds` > 0 ou null, `completed` boolean, `updated_at`), PK (`user_id`, `recording_id`), FKs com `on delete cascade`, índice por (`user_id`, `updated_at desc`), RLS: cada um só lê e escreve as próprias linhas, e só grava em vídeo publicado a que tem acesso (`private.has_recording_access` ou o equivalente que existir). Faça uma RPC `save_recording_progress(p_recording_id, p_position, p_duration)` (`security invoker` ou `definer` com checagens) que faz o upsert, calcula `completed` (90%+, nunca volta para false) e limita a posição à duração. CHECKs no banco.
- [ ] `listMyProgress` (só vídeos publicados da área, mais recente primeiro) e `saveProgress` (chama a RPC) no `SupabaseRecordingRepository`.
- [ ] `progressPercent` e `resumePosition` com testes unitários escritos antes (TDD) em `apps/web/tests/unit/recording-progress.test.ts`.
- [ ] Teste de integração em `apps/web/tests/integration/` seguindo os existentes (membro salva e lê o próprio; outro usuário não lê; quem não tem acesso não grava; completed não volta). Ele só roda com o banco de teste: se não houver `VIPPIN_TEST_DB_REF`, escreva mesmo assim e diga que não rodou.

### B2: agenda por mês
- [ ] `listInRange` no `SupabaseMemberEventRepository` (mesma visibilidade de `listUpcoming`/`listPast`, sem cancelados, ordenado por início). Se a RLS já cobre, é só a consulta.

### B3: presença
- [ ] Migration `20270125_area_presence_realtime.sql`: política de Realtime Authorization em `realtime.messages` para os tópicos `area-presence:{areaId}` (select e insert de presença só para dono ou membro ativo da área; usar as funções `private.*` que já existem para acesso à área). Leia a doc da Supabase (Realtime Authorization, canais privados) e siga o padrão.
- [ ] Implementar `subscribeToAreaPresence` em `apps/web/src/lib/community/presence.ts`: canal `private: true`, `presence.key = userId`, track de `me`, junta por usuário, `updateActivity` re-tracka. Uma assinatura por área compartilhada entre componentes, como o `realtime.ts`.
- [ ] Função pura que junta o estado de presença em lista única por usuário (dono primeiro, depois por nome), com teste unitário.

### B4: verificação
- [ ] Em `apps/web`: `mise exec node@24 -- npx -y pnpm@12.18.0 test`, `mise exec node@24 -- npx tsc --noEmit`, `mise exec node@24 -- npx next lint --dir src`. Não aplique as migrations em banco nenhum: o Claude aplica depois de revisar.

## Frente agy: encaixe nas telas

### W1: continuar assistindo
- [ ] Hook `apps/web/src/hooks/use-recording-progress.ts` (ou em `components/recordings/`): carrega `listMyProgress(areaId)` uma vez por área e expõe um mapa por `recordingId`. Falhou = sem progresso, sem erro na tela.
- [ ] Player da página do vídeo: retoma em `resumePosition(...)` e salva com `saveProgress` a cada `PROGRESS_SAVE_INTERVAL_MS` tocando, ao pausar, ao terminar e ao sair da página (`pagehide`), só acima de `PROGRESS_MIN_SECONDS`. Não reescreva o player: use eventos do `<video>` que o `RecordingVideoPlayer`/`video-player.tsx` já expõe (se precisar de uma prop `onTimeUpdate`/`onReady`, adicione do jeito mais simples e diga no relatório).
- [ ] Início: fileira "Continuar assistindo" antes de "Vídeos novos" (só os não concluídos, mais recente primeiro; some se vazia). Cards com barra fina de progresso embaixo da arte (`bg-primary` sobre `bg-white/20`, animando com `scaleX`) e, na linha de baixo, "45%" ou "Visto".
- [ ] Página do vídeo: na lista "Mais vídeos", barra de progresso nas miniaturas e "Assistindo agora", "45% visto" ou "Visto".

### W2: online agora e número de membros
- [ ] Na casca (`community-shell.tsx`): assinar `subscribeToAreaPresence` com o usuário logado e `updateActivity` conforme a página ("vendo {título}", "em #canal", "na agenda", "em membros", "nas vagas", "no início"). Na coluna da direita, abaixo da live: "Online agora" com o número e até 8 pessoas (avatar com bolinha `bg-success`, nome, atividade); "e mais N" se passar. Se só você estiver online, a seção mostra só você. Na página do vídeo (rota de foco) a presença continua, só não aparece.
- [ ] Embaixo do nome da área, na coluna esquerda: "N membros" (total de `communityRepository.listMembers(areaId, 0, "")`), link para a aba Membros.

### W3: criador agenda pela agenda
- [ ] `MemberEventForm` ganha props opcionais `defaultStartsAt?: Date` e `onSaved?: (event: MemberEvent) => void` (com `onSaved`, não navega para o painel). O painel continua igual.
- [ ] Na agenda, para o dono: o "+" e o clique num dia vazio do calendário (num dia com eventos, um botão "+" pequeno no canto ao passar o mouse) abrem um `Dialog` com o formulário (planos via `memberAreaRepository.listPlans(areaId)`, data do dia às 19h). Salvou: fecha, recarrega o mês e mostra toast "Evento marcado". Dia que já passou não abre.
- [ ] O calendário passa a buscar o mês visível com `listInRange(areaId, início da grade, fim da grade)` ao trocar de mês, com estado de carregando discreto na grade. A visão Lista continua com `listUpcoming`/`listPast`.

### W4: verificação
- [ ] Mesmos comandos da B4. Os stubs lançam erro até o merge com o Codex: trate o erro (sem quebrar a tela) e teste a lógica de UI que der com funções puras.

Commits em pt-BR (`feat(membros): ...`), sem push. Relatório final: arquivos, o que ficou de fora, verificações.
