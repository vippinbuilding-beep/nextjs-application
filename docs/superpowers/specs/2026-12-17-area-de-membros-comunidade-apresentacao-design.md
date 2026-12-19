# Área de membros: comunidade estilo Discord, apresentação e ajustes gerais

Data: 2026-12-17. Status: design revisado; aguardando aprovação final do documento.

## Por que

A área de membros funciona, mas é pouco agradável para quem paga e pouco
convincente para quem chega. O objetivo é que a comunidade pareça viva e fácil
de usar (o membro continua pagando) e que a página de apresentação mostre, em
poucos segundos, o que se ganha ao assinar (converte mais).

## Objetivos

1. **Comunidade com cara de chat (Discord):** resposta citada no fluxo do canal
   no lugar das threads, mensagens agrupadas, ações no hover, marcador de
   novas mensagens.
2. **Página de apresentação cheia:** criador, canais, próximos eventos, planos,
   botão de assinar sempre à mão.
3. **Ajustes gerais:** navegação de dentro da comunidade, evento ao vivo
   visível, "Minhas áreas" mostrando o que mudou, destaque do evento de hoje.

## Fora do escopo (não fazer)

- "Digitando…", presença online e lista de membros na lateral (pede presença
  em tempo real e pesa no celular fraco).
- Arrastar para trocar de canal no celular.
- Número de membros na apresentação (pode expor comunidade pequena).
- Mostrar qualquer mensagem dos canais a quem não é membro.

## Anti-objetivos (falha mesmo que funcione)

- Visitante consegue ler conteúdo pago (mensagens, link da chamada, descrição
  completa do evento) por qualquer caminho: página, função no banco ou rota.
- Respostas que já existem somem ou perdem o vínculo com a mensagem original.
- Membro consegue publicar no canal de avisos por qualquer caminho.
- A comunidade fica mais pesada (Motion importado estático, loops, animação de
  entrada no carregamento). Seguir as regras de movimento do `CLAUDE.md`.

## Abordagens consideradas

**Respostas citadas**
- **Escolhida: coluna nova `reply_to_id`.** As threads antigas são convertidas
  em mensagens de canal citando a original; `parent_id` deixa de aceitar valor
  novo. Cada coluna tem um significado e a regra "avisos só leitura" fica
  simples no banco (hoje `can_post_in_community` libera membro em canal
  `creator_only` justamente quando `p_parent_id` não é nulo).
- Descartada: reaproveitar `parent_id` mostrando as respostas no fluxo. Mistura
  dois significados na mesma coluna e mantém a brecha dos avisos.

**Dados públicos da apresentação**
- **Escolhida: função `SECURITY DEFINER` no banco** que devolve só os campos
  liberados, no padrão de `claim_profile_slug`. As tabelas seguem fechadas.
- Descartada: ler com a service role na página. O projeto restringe essa chave
  aos Route Handlers e um descuido expõe tudo.

**Entrega**
- **Escolhida pelo usuário: um PR só** com as três frentes (contra a
  recomendação de três PRs). Os commits devem sair separados por frente
  (banco, comunidade, apresentação, ajustes) para facilitar a revisão.

## 1. Comunidade

### Responder citando (decidido)

- Toda mensagem tem a ação **Responder**. O campo de texto mostra uma faixa
  "Respondendo a {nome}" com ✕ para cancelar e Esc também cancela. A mensagem
  enviada entra no fluxo do canal com uma citação de uma linha em cima
  (avatar pequeno, nome, trecho do texto ou "Imagem").
- Clicar na citação rola até a original e a destaca (reaproveitar o
  `?post=` + `highlightId` que já existe). Se a original não está carregada,
  carrega as páginas anteriores até ela, ou mostra um aviso curto se ela for
  antiga demais (decisão do builder sobre o limite).
- Original apagada: a citação vira "Mensagem apagada" em itálico, sem link.
- Quem foi respondido recebe `community_reply` (como hoje, exceto se for o
  próprio autor ou já tiver sido mencionado). Título: "{autor} respondeu você
  em #{canal}". O `href` aponta para `?post={id da resposta}`.
- **Threads deixam de existir**: some o painel lateral (`community-thread.tsx`),
  o contador "N respostas" e o `?thread=`. Links antigos com `?thread=X`
  (notificações já entregues) passam a se comportar como `?post=X`.
- Mensagem apagada some do fluxo (não há mais "lápide com respostas"); as
  respostas a ela continuam, com a citação "Mensagem apagada".

### Avisos só leitura (decidido)

- Em canal `creator_only` só o criador publica. O membro não tem campo de
  texto (no lugar, a linha "Só {criador} publica em #{canal}. Reaja com um
  emoji.") e pode reagir.
- No banco, `can_post_in_community` perde a exceção de thread: membro nunca
  publica em `creator_only`.

### Regras da resposta no banco

- `reply_to_id uuid references community_posts(id) on delete set null`.
- No insert: a original precisa existir, estar no mesmo canal e não estar
  apagada (mesma checagem que hoje é feita para `parent_id`).
- `parent_id`: CHECK/trigger que recusa valor não nulo em post novo. A coluna,
  `reply_count` e `last_reply_at` ficam no banco só como histórico (mesma
  política de `product_comments`). O builder decide se remove os índices e o
  trigger de contagem de respostas.
- Notificação: o trigger de `community_reply` passa a usar `reply_to_id`.
- **"Novo aviso" (`community_announcement`) só dispara para post do criador
  em canal de avisos sem citação** (`reply_to_id is null`). Resposta do
  criador citando um aviso notifica só quem foi respondido. Decisão minha.

### Migração das threads existentes

Numa migration com prefixo de data livre (hoje o próximo é `20270105`):
para cada post com `parent_id`, `reply_to_id := parent_id` e
`parent_id := null`. O `created_at` é mantido, então a resposta aparece no
fluxo na data em que foi escrita. **Comentários antigos de membros em canais
de avisos ficam visíveis** como mensagens citando o aviso (histórico, decisão
do usuário); daqui para frente ninguém além do criador escreve ali. Os triggers de update que proíbem mudar
`parent_id` precisam ser contornados só dentro da migration. Notificações
antigas não são reescritas (o `?thread=` é tratado na UI).

### Outros ajustes (propostos e aceitos)

- **Agrupamento:** mensagem do mesmo autor, no mesmo dia, até 5 min depois da
  anterior e **sem citação** aparece sem avatar e nome (hora curta no hover,
  à esquerda, como no Discord). Mensagem com citação sempre abre grupo novo.
  Regra pura e testável em `apps/web/src/lib/community/`.
- **Barra de ações flutuante:** reagir, responder e menu (⋯) aparecem no
  canto superior direito da mensagem no hover/foco (só com
  `(hover: hover) and (pointer: fine)`; por teclado, ao focar a mensagem).
  No toque, segurar a mensagem (~400 ms) abre um painel de baixo (`Sheet`)
  com as mesmas ações e os emojis. As reações já dadas seguem visíveis embaixo
  do texto; o botão "Responder"/"N respostas" fixo sai.
- **"Novas mensagens":** ao abrir um canal com não lidas, uma linha com esse
  texto marca a primeira não lida (precisa do último horário de leitura do
  canal, que já existe em `community_reads`) e a rolagem começa nela.
- **"Ver mais recentes":** botão flutuante no rodapé do fluxo quando o usuário
  está longe do fim e chegou mensagem nova; rola até o fim.

## 2. Página de apresentação (`/@{slug}/membros`)

Ordem da página (aceita pelo usuário):

```
capa grande (se houver)
# Nome da área
descrição
[ Assinar a partir de R$ X/mês ]  ← rola até #planos
(foto) Nome do criador  @slug
       bio · ver perfil
## O que tem lá dentro   (canais)
## Próximos eventos      (até 3)
## Planos
## Regras                (recolhidas)
```

- **Criador:** avatar, nome, @, bio (do perfil público, já carregado na
  página) e link para `/@{slug}`.
- **Canais:** todos os canais da área, na ordem do painel: ícone (avisos ou
  bate-papo), nome e descrição. Canal restrito a planos mostra "Só no plano
  {nomes}". Nunca mensagens.
- **Próximos eventos:** até 3 futuros, não cancelados: capa, data/hora
  (fuso de São Paulo, como o resto), título e "Só no plano {nomes}" quando
  restrito. Sem descrição, sem link da chamada, sem link para a página do
  evento. Sem eventos futuros, a seção some.
- **Botão de assinar:** mostra o menor preço mensal dos planos ativos. No
  celular fica fixo no rodapé (`bg-background/95`, sem blur) depois que o
  título sai da tela; o espaço é reservado para não gerar CLS. Só aparece para
  quem pode assinar (não para membro, dono ou área em rascunho).
- **Membro ou dono:** no lugar do botão de assinar, "Entrar na comunidade" e
  "Ver agenda", como hoje.
- **Regras:** recolhidas (`<details>`, sem JS), título "Regras da comunidade".
- Sem número de membros.

### Dados

- Função `public.get_member_area_preview(p_area_id uuid)` `SECURITY DEFINER`,
  `stable`, executável por `anon` e `authenticated`. Devolve `null`/vazio se a
  área não está `active`, a não ser para o dono (rascunho).
  Retorna canais (`name`, `description`, `post_policy`, nomes dos planos) e os
  próximos 3 eventos (`id`, `title`, `starts_at`, `duration_minutes`, se tem
  capa, nomes dos planos). Nada além disso.
- Interface e implementação pelo repository pattern
  (`@vippin/core` → `@vippin/supabase`), ou chamada direta no Server Component
  pelo `createSupabaseServerClient` (permitido para leitura pública).
- **Capa do evento para visitante:** a rota `api/member-events/[id]/cover` hoje
  exige acesso de membro. Passa a servir também a capa de evento futuro, não
  cancelado, de área ativa (os mesmos que a função devolve), inclusive de
  evento restrito a plano: a capa é vitrine, não conteúdo pago. Aprovado pelo
  usuário. Capa de evento passado, cancelado ou de área em rascunho continua
  só para membros.

## 3. Ajustes gerais

- **Menu da área no topo da comunidade:** o nome da área vira um botão que
  abre um menu: "Página da área" (`/@{slug}/membros`), "Gerenciar assinatura"
  (`/my-memberships`; não aparece para o dono) e "Perfil do criador"
  (`/@{slug}`). A seta de voltar vai para `/my-memberships` (membro) ou
  `/painel/membros` (dono). No celular, os mesmos itens no rodapé da gaveta.
- **Cartão "Próximo evento" no topo da lista de canais:** título e data do
  próximo evento; leva à página do evento. Na janela em que o link libera
  (15 min antes) e durante o evento, vira "Ao vivo agora · Entrar" com um
  ponto pulsando (único loop). Sem evento futuro, não aparece. Usa a fase que
  já existe (`getMemberEventPhase`).
- **"Minhas áreas" (`/my-memberships`):** cada cartão ganha "N mensagens
  novas" (soma das não lidas dos canais que a pessoa vê) e "Próximo evento:
  {data}". Para não fazer uma chamada por área, uma função no banco devolve os
  dois números para todas as áreas do usuário (o builder decide o formato).
- **Agenda:** evento de hoje (ou ao vivo) aparece em destaque no topo, maior,
  antes de "Próximos".

## Restrições

- Tudo do `CLAUDE.md`: pt-BR, tokens, Espectro 2, cantos, sem `uppercase`,
  tema claro e escuro, sem Motion estático na comunidade (CSS e
  `popElement`/`useFlipList` quando servir), animar só transform/opacity.
- Toda tabela e função nova com RLS/CHECK; validação real no banco.
- Migrations com prefixo de data único, uma por assunto (respostas e
  migração das threads; avisos só leitura; preview pública; resumo de
  "Minhas áreas").
- `pnpm lint`, `pnpm typecheck` e `pnpm build` (conferir tamanho das rotas
  da comunidade e da apresentação).

## Testes

- `unit/`: agrupamento de mensagens; resolução da citação (original
  carregada, apagada, ausente); posição da linha "Novas mensagens"; menor
  preço do botão de assinar.
- `integration/`: resposta citada do criador em avisos não gera
  `community_announcement`; visitante obtém a capa de evento futuro e não a de
  evento passado/cancelado; membro não publica em canal de avisos (nem com
  `parent_id`/`reply_to_id`); `reply_to_id` de outro canal é recusado;
  `parent_id` novo é recusado; a migração converte uma thread e mantém
  a ordem; `get_member_area_preview` não devolve área em rascunho a visitante
  e não devolve descrição nem link de evento; resposta gera `community_reply`
  para o autor da original.

## Deixado ao builder

- Componentes, nomes de arquivos e divisão do código.
- Limite de busca de mensagem antiga ao clicar numa citação.
- Detalhes visuais dentro das regras do Espectro 2.
- Se remove índices/triggers mortos de `parent_id`.
- Formato da função de resumo de "Minhas áreas".
- Mensagens convertidas pela migração não devem aparecer como não lidas
  ("N mensagens novas" e a linha "Novas mensagens"): conferir a regra de
  `community_reads` e ajustar se preciso.
- Menor preço do botão de assinar: menor `price_cents` mensal dos planos ativos.
