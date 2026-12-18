# Checkout da área de membros (estilo Skool) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a página pública da área (`/@{slug}/membros`) passa a vender como a página "about" de uma comunidade no Skool: conteúdo à esquerda, um cartão de compra fixo à direita com **um** botão de entrar, e um modal de checkout curto (plano → mensal/anual → método → participar) que leva ao checkout hospedado da AbacatePay.

**Architecture:** nada muda no banco nem no fluxo de pagamento. O modal monta o pedido e chama o mesmo `POST /api/member-plans/[id]/subscribe`, que ganha um campo opcional `method` (`card` | `pix`). O Pix só é aceito com a flag `PIX_AUTOMATIC_ENABLED`, que **fica desligada** até o doc 08 ser implementado. As regras de quem pode escolher o quê (recontratação, dono, membro, rascunho) saem da página e viram uma função pura em `@vippin/core/domain/member-checkout`, testada em `apps/web/tests/unit`.

**Tech Stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind v4, `Dialog` de `@vippin/ui/dialog` (Radix), AbacatePay (checkout hospedado), testes com `node --test`.

**Referência visual:** skool.com/ai-makers/about (prints de 18/12/2026): coluna de conteúdo com galeria, linha de fatos (privado, membros, preço, autor), descrição, avaliações; cartão lateral com capa, nome, frase, números e "ENTRAR $9/mês"; modal com "Associação" (mensal / anual com selo "economize 30%"), "Método de pagamento" (Google Pay / Cartão) e "PARTICIPAR DA COMUNIDADE".

## Decisões

Do dono (18/12):

1. **Escopo:** layout em 2 colunas com cartão lateral fixo + modal de checkout. **Galeria de imagens e vídeos** do criador entra (pedido de 18/12), com a descrição da área embaixo. Avaliações ficam para outro PR.
2. **Métodos:** cartão e Pix Automático no modal; o Pix só aparece com `PIX_AUTOMATIC_ENABLED` ligada. Os dois terminam no checkout hospedado da AbacatePay.
3. **Vários planos:** um botão "Entrar" só; o modal lista os planos. Com um plano, o modal fica igual ao do Skool (só mensal/anual).
4. **Número de membros:** não mostrar (mantém a decisão do spec de 17/12).

Calls do Claude (corrigir antes de executar se discordar):

5. **Nada de copiar o visual do Skool**, só a estrutura. Segue o Espectro 2 do `CLAUDE.md`: botão em pílula, amarelo só no "Participar"/"Entrar", sem caixa alta (o Skool usa "ENTRAR", aqui é "Entrar por R$ 49/mês"), sem metadados colados com "·" (a linha de fatos vira itens separados com ícone).
6. **Cartão lateral** = `Card variant="surface"` (painel de compra é um dos casos em que o `CLAUDE.md` permite moldura). Fica `lg:sticky lg:top-8`. No celular ele vira o bloco do topo e a barra fixa de rodapé que já existe (`SubscribeCta`) passa a abrir o modal em vez de rolar até `#planos`.
7. **A seção "Planos" com cartões sai da página.** Benefícios de cada plano passam para o modal (lista curta embaixo do plano escolhido). Isso evita dois lugares para assinar.
8. **Seleção inicial do modal:** primeiro plano (`sort_order`), mensal. Anual mostra o preço por mês equivalente e "R$ X cobrado por ano", com o selo "economize N%" (`annualSavingsPercent`) só se N > 0.
9. **Sem login:** o botão do modal vira "Entrar para participar" e leva a `/login?next=/@{slug}/membros?checkout={planId}.{interval}`. Na volta, a página abre o modal já com essa escolha. Nada de checkout sem conta.
10. **Recontratação (quem cancelou e ainda tem acesso):** o modal só oferece o plano atual (mensal ou anual), com o texto de `resubscribeDescription`. Os outros planos aparecem desativados com "Disponível quando seu acesso atual acabar." É a mesma regra de hoje, só movida para a função pura.
11. **Membro ativo e dono:** o cartão lateral mostra "Entrar na comunidade" e "Ver agenda" (como o `PageHeader` faz hoje); sem modal. Rascunho: sem botão de assinar, mantém o aviso "Rascunho: só você vê esta página."
12. **Modal no celular:** o mesmo `Dialog`, ocupando a largura com margem (não `Sheet`). Seguir as regras de overlay do Radix: filho direto do `Portal` é o conteúdo animado.
13. **Sem Motion.** Troca de plano/intervalo com CSS (`transition-colors`, `ease-spring`). O preço que muda usa `RollingNumber` se já estiver no bundle da rota; se pesar, texto simples. Conferir o tamanho da rota no `next build`.
14. **Pix com a flag desligada:** o servidor recusa `method: "pix"` com 400 "Pix Automático ainda não está disponível." mesmo que alguém mande na mão. Ligar a flag **não** é parte deste PR: depende do doc 08 (sync de `rejectCode`, `payment_method` nas cobranças, repasse em D+7).

## Fora do escopo

- Avaliações da área (tabela, regra de quem avalia, moderação).
- Número de membros, online, administradores.
- Formulário de cartão dentro da Vippin (o cartão continua sendo digitado só na AbacatePay).
- Google Pay / Apple Pay.
- Implementar o Pix Automático de verdade (doc 08).

## Anti-objetivos (falha mesmo que funcione)

- Alguém consegue assinar um plano que não deveria (outro plano durante a recontratação, plano inativo, área em rascunho, o próprio dono) mudando o pedido na mão. A garantia é no servidor, não no modal.
- Pix vira opção pagável com a flag desligada.
- A página fica mais pesada: Motion importado estático, animação de entrada no carregamento, modal no bundle inicial além do necessário.
- Some algum caminho que existe hoje: voltar do checkout (`subscription-return`), recontratar, ver agenda/comunidade sendo membro.

## Arquivos

| Arquivo | O quê |
|---|---|
| `packages/core/src/domain/member-checkout.ts` (novo) | `buildCheckoutOptions`, `parseCheckoutParam`, `formatCheckoutParam` |
| `packages/core/package.json` | export do subpath `./domain/member-checkout` |
| `apps/web/tests/unit/member-checkout.test.ts` (novo) | testes da função pura |
| `apps/web/src/app/api/member-plans/[id]/subscribe/route.ts` | aceita `method` opcional |
| `apps/web/src/lib/member-subscriptions/subscribe-server.ts` | `methods: [input.method]`; recusa `pix` sem a flag |
| `apps/web/.env.local.example` | `PIX_AUTOMATIC_ENABLED=false` comentado |
| `apps/web/src/components/member-area/checkout/checkout-dialog.tsx` (novo) | o modal (client) |
| `apps/web/src/components/member-area/checkout/purchase-card.tsx` (novo) | cartão lateral |
| `apps/web/src/components/member-area/presentation/area-facts.tsx` (novo) | linha de fatos (privada, preço, por {criador}) |
| `apps/web/src/components/member-area/presentation/subscribe-cta.tsx` | barra do celular abre o modal |
| `apps/web/src/app/[creator]/membros/page.tsx` | novo layout; tira a seção "Planos" |
| `apps/web/src/components/member-area/subscribe-plan-buttons.tsx` | apagar se não sobrar uso (conferir com `grep`) |

## Divisão do trabalho (18/12)

O dono pediu: visual primeiro, para ver no `localhost`, com dados de exemplo; backend em paralelo.

| Quem | Branch / worktree | O quê |
|------|-------------------|-------|
| Claude | `feat/area-de-membros-checkout` (este) | contrato (`MemberAreaMedia`, `media-contract.ts`, `gallery-mock.ts`, `MediaGallery`), revisão, merge das duas frentes, verificação |
| agy | `feat/area-de-membros-checkout-frontend` em `~/Work/nextjs-application-agy-checkout` | F1–F3: página em duas colunas, cartão de compra, modal, barra do celular, editor da galeria no painel |
| Codex | `feat/area-de-membros-checkout-backend` em `~/Work/nextjs-application-codex-checkout` | B1–B3: banco e storage da galeria, rotas do contrato, `getMemberAreaMedia`, regras do checkout (Task 1) e método de pagamento (Task 2) |

Fronteira: o Codex não mexe em `apps/web/src/components/**` nem em `page.tsx`/`layout.tsx`; o agy não mexe em migrations, `packages/supabase/**`, `apps/web/src/app/api/**` nem `apps/web/src/lib/member-subscriptions/**`. Quem precisar mudar o contrato para e avisa no relatório.

Dados de exemplo: `gallery-mock.ts` (só em `development`) e `apps/web/public/mock/member-area/`. Saem quando o backend for juntado.

## Tasks

### Task 1: regras do checkout em função pura (TDD)

- [ ] Escrever `apps/web/tests/unit/member-checkout.test.ts` primeiro, cobrindo:
  - visitante sem login: todos os planos ativos, mensal escolhido, `requiresLogin: true`;
  - plano sem anual: o anual não aparece para ele;
  - economia: selo só com `annualSavingsPercent > 0`;
  - recontratação com o plano atual à venda: só ele selecionável, os outros com `disabledReason`;
  - recontratação com o plano atual fora de venda: nenhum selecionável enquanto o acesso corre;
  - membro ativo, dono, área em rascunho, sem planos: `mode` = `member` / `owner` / `draft` / `unavailable` (sem opções);
  - `parseCheckoutParam`: `"{uuid}.month"` válido; plano que não está na lista, intervalo inválido e lixo voltam `null`.
- [ ] Rodar `pnpm --filter @vippin/web test` e ver falhar.
- [ ] Implementar `packages/core/src/domain/member-checkout.ts`. Tipos em inglês, textos de interface em pt-BR. Formato sugerido:

```ts
export type CheckoutMode = "buy" | "resubscribe" | "member" | "owner" | "draft" | "unavailable";

export interface CheckoutPlanOption {
  planId: string;
  name: string;
  benefits: string[];
  monthlyCents: number;
  annualCents: number | null;
  annualSavingsPercent: number; // 0 = sem selo
  disabledReason: string | null;
}

export interface CheckoutOptions {
  mode: CheckoutMode;
  plans: CheckoutPlanOption[];
  initial: { planId: string; interval: BillingInterval } | null;
  lowestMonthlyCents: number | null;
}
```

- [ ] Mover para cá o `benefitLines` que hoje está na `page.tsx`.
- [ ] Testes passando. Commit: `feat(membros): regras do checkout em função pura`.

### Task 2: método de pagamento no servidor

- [ ] Teste unitário (em `member-checkout.test.ts` ou `subscription-rules.test.ts`) para `resolveSubscribeMethod(method, pixEnabled)`: sem `method` = `card`; `pix` com flag = `pix`; `pix` sem flag = erro; outro valor = erro.
- [ ] Rota `subscribe`: lê `method` opcional do corpo; erro 400 com mensagem em pt-BR.
- [ ] `startSubscription` recebe `method` e manda `methods: [method]` ao gateway. Flag lida de `process.env.PIX_AUTOMATIC_ENABLED === "true"` num helper `server-only`.
- [ ] Conferir que a checagem de recontratação no servidor (`subscribe-server.ts`) já barra outro plano. Se não barrar, é bug: teste de regressão primeiro (`// Bug: ...`), depois a correção.
- [ ] `.env.local.example` com a flag documentada. Commit: `feat(membros): método de pagamento na assinatura, Pix atrás de flag`.

### Task 3: modal de checkout

- [ ] `checkout-dialog.tsx` (client) recebe `CheckoutOptions`, `pixEnabled`, `loggedIn`, `returnPath`, `areaName`, `coverSrc`.
- [ ] Estrutura: cabeçalho com avatar/capa pequena e nome da área; "Plano" (radio group, só se houver mais de um); "Cobrança" com dois cartões radio, mensal e anual (anual com selo de economia); benefícios do plano escolhido; "Pagamento" com cartão (e Pix com a flag); botão amarelo "Participar por R$ X/mês" (ou "/ano").
- [ ] Acessibilidade: `radiogroup` nativo (`<input type="radio">` estilizado), foco visível em violeta (`ring`), `DialogTitle` e `DialogDescription`, erro com `role="alert"`.
- [ ] Ação: o mesmo `fetch` de hoje (`subscribe-plan-buttons.tsx`), com `{ interval, method }`; estado "Abrindo pagamento..." e erro inline.
- [ ] Sem login: o botão vira "Entrar para participar" com `buildLoginUrl({ next: returnPath + "?checkout=" + formatCheckoutParam(...) })`.
- [ ] Carregar o modal com `next/dynamic` ao primeiro clique (ou `ssr: false` com o espaço já reservado), para não pesar a primeira pintura.
- [ ] Commit: `feat(membros): modal de checkout`.

### Task 4: página em duas colunas

- [ ] `page.tsx`: monta `CheckoutOptions` no servidor (reaproveita as consultas de membership/recontratação que já existem) e passa adiante.
- [ ] Layout `lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12`, `PageShell` sem `width="narrow"`.
  - Esquerda: título, capa grande (`MemberAreaCover`), `AreaFacts` (Privada, "a partir de R$ X/mês", "Por {criador}" com avatar), descrição, `CreatorBlock`, canais, eventos, vagas, regras.
  - Direita: `PurchaseCard` com capa, nome, primeira linha da descrição e o botão (ou "Entrar na comunidade"/"Ver agenda" para membro e dono).
- [ ] `?checkout=` válido na URL abre o modal já com a escolha; inválido é ignorado. Depois de abrir, limpar o parâmetro com `history.replaceState` (sem navegação).
- [ ] `SubscribeCta`: a barra do celular abre o modal; o `IntersectionObserver` passa a esconder a barra quando o `PurchaseCard` está na tela (não mais `#planos`).
- [ ] Remover a seção "Planos" e o `subscribe-plan-buttons.tsx` se nada mais usar.
- [ ] Commit: `feat(membros): página da área em duas colunas com cartão de compra`.

### Task 5: verificação

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm --filter @vippin/web test`.
- [ ] `pnpm turbo run build --filter=@vippin/web` e comparar o tamanho de `/[creator]/membros` com a `develop` (anotar no PR).
- [ ] Na mão, com `ABACATEPAY_DEV_MODE=true`, nos temas claro e escuro, em 390 px e 1280 px:
  - visitante deslogado → login → volta com o modal aberto na escolha certa;
  - assinar mensal e anual até a tela de retorno (`subscription-return`);
  - recontratação: só o plano atual selecionável;
  - membro e dono: sem modal, com "Entrar na comunidade";
  - rascunho: sem botão de assinar;
  - `method: "pix"` pelo `curl` com a flag desligada → 400.
- [ ] Prints do antes e depois para o PR.

## Riscos

- **Plano único com anual muito barato** pode deixar o "economize" grande demais; o selo usa o número real e não arredonda para cima.
- **Recontratação** é a parte com mais regra; a Task 1 cobre os casos antes de mexer na tela.
- **Bundle:** `Dialog` do Radix já é usado em outras telas, mas não nesta rota. Medir na Task 5.

## Pedido de 18/12 (depois da primeira prévia)

- O criador edita tudo da página: galeria (imagens e vídeos), capa e descrição. A galeria já tem editor no painel (`member-area-gallery-editor.tsx`); a descrição usa o formulário da área.
- **Avaliações do público** logo abaixo da descrição. Visual pronto com dados de exemplo (`ReviewsSection`, `MemberAreaReview`, regras em `@vippin/core/domain/member-area-review` com teste). Falta o backend:
  - [ ] Tabela `member_area_reviews` (área, autor, nota 1–5, texto até 2000, datas), uma por pessoa por área (pode editar), RLS e CHECK.
  - [ ] Quem avalia: quem é ou foi membro pagante, depois de alguns dias de acesso (sugestão: 7 dias); o dono não avalia. `memberForDays` e `stillMember` calculados da membership.
  - [ ] Leitura pública por função `SECURITY DEFINER` (só nome, foto, nota, texto e datas), como `get_member_area_preview`.
  - [ ] Tela para o membro avaliar (dentro da comunidade) e moderação do criador (ocultar avaliação abusiva).
- Saíram da página pública: canais, vagas, regras, "Ver agenda", bloco do criador e link da página no cartão.
