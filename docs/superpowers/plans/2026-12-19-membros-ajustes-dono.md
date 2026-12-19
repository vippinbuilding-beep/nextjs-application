# Ajustes do dono na área de membros (19/12/2026)

Branch `feat/membros-ajustes-dono` (worktree `~/Work/nextjs-application-claude-ajustes`),
a partir da `develop` (3009132, depois do PR #58). Um PR só, com um commit por item.

## 1. Erro "new row violates row-level security policy for table recordings"

**Causa provável:** `SupabaseRecordingRepository.create` faz `insert(...).select().single()`.
O `RETURNING` passa pela política de leitura `recording_read`, que chama
`private.has_recording_access(id)`. Essa função faz um `select` novo na tabela e ainda
não enxerga a linha que acabou de entrar, então o Postgres recusa e mostra a mensagem
de "new row violates". O insert em si (`creator_id = auth.uid()`) passa.

- Teste primeiro: teste de integração que cria um vídeo com o cliente do criador
  (não o admin, que pula a RLS) e espera sucesso. Hoje tem que falhar com o erro do print.
- Correção: migration `20270128_recording_read_own.sql` com
  `recording_read ... using (creator_id = auth.uid() or private.has_recording_access(id))`.
  A coluna é lida da própria linha, sem consulta nova.
- Aplicar na develop (SQL + versão em `supabase_migrations.schema_migrations`), como no #58.
  Produção fica para o dono.

## 2. Tirar a atividade dos membros online ("em membros")

No `OnlineMembersCard` cada pessoa mostra onde está ("em membros", "no início", "vendo ...").
- Tirar a linha de atividade do cartão: fica foto, nome e a bolinha de online.
- Ajustar `community-presence.test.ts` (o texto deixa de ser exibido). Se nada mais usar a
  atividade, parar de enviá-la na presença em vez de só esconder.

## 3. Cartão "Próxima live" com a capa do evento

Hoje é texto solto (título, criador, data) e um botão "Me lembra".
- Novo `NextEventCard`: capa do evento em 16:9 (`coverPath`; sem capa, fundo cinza com
  o título), selo "Ao vivo" ou a data por cima da capa, título e dia/hora abaixo.
  O cartão inteiro leva ao evento; "Me lembra" vira um botão menor ao lado da data.
- Monocromático (ver gosto visual): sem gradiente, sem cor fora o vermelho do "ao vivo".
- "Depois" segue como lista curta, com miniatura pequena da capa.

## 4. Aba "Início" no estilo vitrine (Netflix/YouTube)

Hoje "Início" aponta para a lista de vídeos (vazia no print). Vira uma vitrine:
- **Destaque no topo:** a próxima live (ou a que está ao vivo) com a capa grande, título,
  data e o botão principal. Sem live marcada, o vídeo mais recente ocupa o destaque.
- **Fileiras roláveis na horizontal**, cada uma só aparece se tiver item:
  "Continue assistindo" (usa `recording_progress`), "Próximas lives", "Vídeos recentes".
  Capas 16:9, título embaixo, rolagem com setas no PC e arrasto no celular (CSS scroll-snap,
  sem Motion).
- Estado vazio para o criador: um convite com o botão "Novo vídeo"/"Nova live",
  sem a caixa com borda do print.
- **Referências do dono (Prime Video, Apple TV+, tela inicial do PS5): UI limpa e suave.**
  - Destaque que ocupa a largura toda: a capa vai até a borda e escurece embaixo e à
    esquerda num degradê preto, só para dar leitura ao texto (sem cor). Título grande,
    uma linha de informação (data/hora ou duração), uma frase curta e um botão só.
  - Mais de um destaque (live ao vivo, próxima live, vídeo novo): troca por pontinhos
    discretos ou setas redondas pequenas, sem passar sozinho.
  - Fileiras: título da fileira à esquerda e "Ver tudo" à direita; capas 16:9 com
    canto médio (~12 px), título e uma linha cinza abaixo ("Ao vivo", "Novo", "45% assistido").
    "Continue assistindo" com barra fina de progresso sobre a capa.
  - Suave: hover só no mouse, com a capa crescendo pouco (scale ~1.03) e a borda
    clareando; nada de sombra colorida, gradiente colorido ou caixa em volta das seções.
  - Muito espaço preto, poucos elementos por tela, tipografia grande e leve.
- A lista completa de vídeos continua em "Vídeos".
- Dados: reaproveitar os repositórios de eventos, vídeos e progresso; sem tabela nova.

## 5. Tirar o roxo e o rosa da Vippin toda

O `--ring` (anel de foco) é violeta, a aurora é lilás → rosa → pêssego e há gradientes
rosa/roxo nos avatares da área (`--member-gradient-*`).
- `globals.css`: `--ring`/`--sidebar-ring` em cinza neutro (claro e escuro), `--chart-1`/`--chart-2`
  em tons neutros, `--aurora` vira cinza (ou some), `--member-gradient-*` viram tons de cinza.
- Remover os usos da aurora (`bg-aurora`, `border-aurora`, `aurora-glow`) nas 13 telas que usam,
  o gradiente do `opengraph-image.tsx` e as cores `violet`/`pink` do `icon-tile.tsx`.
- Atualizar a seção de UI do `CLAUDE.md`: identidade monocromática, amarelo só na ação principal.
- Teste que trava: nenhum `#8b5cf6`, `#ec4899`, `violet-`, `pink-`, `purple-`, `fuchsia-` em `apps/` e `packages/ui`.
- Conferir com prints (claro e escuro) da landing, login, painel e área de membros.

## 6. Data e hora no padrão brasileiro, com seletor do nosso design

O `type="date"`/`type="time"` nativo mostra `02/19/2027` e `07:00 PM` (idioma do navegador)
e abre o calendário do sistema.
- **Data:** botão no formato dos campos que abre um `Popover` com o `Calendar` do
  `@vippin/ui` (react-day-picker) em `ptBR`; mostra "19/02/2027" ou "sex., 19 de fev. de 2027".
  Calendário com o estilo da casa: dia escolhido em branco/preto, hoje sublinhado, sem roxo.
- **Hora:** `Select` com horários de 15 em 15 min no formato 24 h ("19:00"), igual ao
  campo "Duração".
- O valor enviado continua `yyyy-mm-dd` e `HH:mm`, então o servidor não muda.
- Componentes `DateField` e `TimeField` em `apps/web/src/components/ui/` (só o web usa).
- Procurar outros `type="date"`/`type="time"` e trocar também.

## Verificação

- `pnpm typecheck`, `pnpm lint`, testes unitários e os de integração novos.
- `next build` para conferir o tamanho da rota da área.
- Prints no Chrome headless de cada item (claro e escuro, PC e celular).
- Push e PR só quando o dono pedir.
