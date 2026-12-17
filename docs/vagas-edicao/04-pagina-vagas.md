# 04. Página de vagas na área de membros

**Objetivo:** o membro abre "Vagas" no menu da área e encontra as mesmas
informações e filtros do SME Vagas, no visual da Vippin. O admin liga a página
por área.

Branch: `feat/vagas-pagina`.

## Ligar a página (dashboard)

- Em `apps/dashboard`, na ficha do criador (`/usuarios/[id]`), se ele tiver
  área de membros: a chave "Página de vagas de edição de vídeo".
- A escrita passa por um Route Handler do dashboard: confere o admin pela
  allowlist e grava em `member_area_pages` com a service role, preenchendo
  `enabled_by`. Desligar apaga a linha.
- O criador não vê chave no `/painel/membros` (D2). Só aparece um texto: "A
  página de vagas está ligada na sua área."

## Rota do membro

`apps/web/src/app/[creator]/membros/(area)/vagas/page.tsx` + `loading.tsx`
(`PageSkeleton`), dentro do `CommunityShell` que já existe.

- O layout da área passa `pages` (de `member_area_pages`) ao `CommunityShell`.
  O item "Vagas" (ícone `BriefcaseBusiness`) aparece abaixo de "Agenda", só
  com a página ligada. Helper `memberJobsPath(slug)` ao lado de
  `memberAgendaPath`.
- Página desligada: `notFound()`. Sem acesso: a mesma tela de "só para quem
  participa" da comunidade. O dono vê a página.
- Os dados chegam no cliente por `jobBoardRepository.listOpenJobs()` e
  `getStatus()`, já filtrados pela RLS. Como no SME, carrega as abertas
  (centenas) uma vez e filtra no navegador.

## O que a página mostra (igual ao SME)

1. **Cabeçalho** (`PageHeader`): "Vagas de edição de vídeo", com a
   descrição "Vagas de 6 fontes, revisadas todo dia. Sempre confira os detalhes
   na vaga original."
2. **Status**, em elementos separados (sem "·"): "312 vagas abertas",
   "Atualizado hoje às 07:12", "18 novas nas últimas 24 h".
3. **Busca** (`Input`): ignora acento e maiúsculas. Procura no título,
   resumo, nicho, formato, empregador e palavras-chave da IA.
4. **Seletores** (`Select`), cada um só com as opções presentes e com contagem:
   formato, modalidade (remota, presencial ou híbrida), origem (gringa ou
   brasileira), idioma, ordenar (mais recentes, maior valor).
5. **Fonte**: pílulas Todas, YT Jobs, Himalayas, LinkedIn, Indeed, X,
   Reddit. Escolhe uma; fonte sem vaga some.
6. **Selos**: Novas 24h, Paga bem, Aceita iniciante e Trial pago, que se somam.
   Cada pílula mostra a contagem. Sob "Paga bem", uma nota curta com os pisos
   em dólar.
7. **Lista**: 36 por vez (`JOB_BOARD_PAGE_SIZE`), com o botão "Mostrar mais
   vagas (N restantes)". Mudar um filtro volta para as primeiras 36. Sem
   resultado: "Nenhuma vaga com esses filtros" e "Limpar filtros".
8. **Cartão** (`job-card.tsx`), de cima para baixo:
   - foto do empregador, nome, inscritos ou fonte e "há N dias";
   - a bandeira do idioma em SVG (o Windows não tem emoji de bandeira);
   - título em pt-BR;
   - valor com período, ou "Valor a combinar";
   - resumo;
   - tags (Paga bem, Aceita iniciante, Trial pago, cidade ou país aceito,
     formato, nicho, tipo de contrato);
   - "Aplicar", que abre a vaga original numa aba nova
     (`rel="noopener noreferrer nofollow"`).

A explicação "Maior valor ordena sem olhar o período; para comparar, ligue
Paga bem e escolha um formato" vem do SME e aparece como dica no seletor de
ordenação.

## Visual (Espectro 2)

- `LayoutBackground` e `PageShell` já vêm da casca da área. A lista fica solta,
  com cada vaga num `Card variant="outline"` (é uma lista densa), `rounded-2xl`.
- O "Paga bem" é o único selo com acento (`border-aurora`). Os outros são
  neutros. Sem caixa alta.
- Amarelo: nenhum botão de vaga usa `primary`, porque a tela tem dezenas de
  "Aplicar" e o amarelo é só da ação principal. "Aplicar" usa `secondary`
  em pílula.
- Claro e escuro só com tokens. As cores das marcas das fontes aparecem só
  no logo de fallback.
- Celular (abaixo de 700 px): busca numa linha inteira, seletores em duas
  colunas e a ordenação sozinha numa linha.
- **Sem Motion.** O que mexe é CSS: as vagas novas do "Mostrar mais" entram
  com fade curto (só os itens novos) e as pílulas usam `interactive-press`.
- Fotos de fora: `<img loading="lazy" referrerPolicy="no-referrer">`, só
  https (`safeHttpsUrl`). Se a foto falta ou falha, entra o logo da fonte
  (`onError`). Sem `next/image`, porque os domínios são imprevisíveis.
- Todo texto vem do banco e é renderizado pelo React como texto, nunca
  `dangerouslySetInnerHTML`.

Componentes em `apps/web/src/components/job-board/`:

- `job-board-view.tsx` (estado dos filtros, que só chama `filterJobs`,
  `sortJobs` e `countByFacet` do core);
- `job-filters.tsx`, `job-card.tsx`, `source-logo.tsx`, `lang-flag.tsx`.

## Apresentação pública

Em `/@slug/membros`, com a página ligada: um bloco "Vagas de edição de vídeo"
com a contagem lida no servidor (service role, só o número; a RPC
`get_member_area_preview` não está na `develop`) ("312 vagas abertas hoje, de 6
fontes, atualizadas todo dia"). Nunca mostra uma vaga.

## Testes

- Unit: os filtros já estão no PR 1. Aqui, `memberJobsPath`.
- Manual: membro ativo vê; membro cancelado vê a tela de bloqueio; área sem
  a página dá 404; o admin liga e desliga pelo dashboard; claro e escuro;
  celular; 36 + "Mostrar mais"; foto quebrada vira logo.

## Checklist

- [ ] Chave no dashboard
- [ ] Item "Vagas" no `CommunityShell`, página e `loading.tsx`
- [ ] Filtros, cartão e paginação
- [ ] Bloco na apresentação
- [ ] `pnpm build`: conferir o tamanho da rota
