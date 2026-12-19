# Ajustes do checkout da área de membros (pedido de 18/12/2026)

Três pedidos do dono, feitos na branch `feat/area-de-membros-checkout`:

1. O criador poder ver a página da comunidade (checkout) como comprador.
2. Tirar o "No crédito" da opção Cartão.
3. Fazer o Pix Automático funcionar (hoje aparece "Em breve").

Ordem: 2 → 1 → 3 (do mais simples ao que depende da AbacatePay).

---

## 1. Tirar "No crédito" (5 min)

`apps/web/src/components/member-area/checkout/checkout-dialog.tsx:371`

- Apagar o `<span>` "No crédito". A opção fica só com o ícone e "Cartão".
- Para as duas opções ficarem iguais, a do Pix também perde a segunda linha
  quando estiver ligada ("Débito no banco"). Enquanto a flag estiver
  desligada, "Em breve" continua.
- Verificação: print do modal no Chrome headless (tema `noir`).

## 2. Criador vê a página como comprador

Hoje `page.tsx:140` calcula `isOwner` e, para o dono, esconde o botão de
assinar (`showSubscribeCta`, `canStartCheckout`) e mostra os atalhos de membro.

**Como fica:**

- Na página, só para o dono, um botão "Ver como comprador" (perto do título
  ou no cartão de compra). Ele leva para `/@{slug}/membros?como=comprador`.
- Com `?como=comprador` e o usuário sendo o dono, a página é montada como se
  fosse um visitante logado sem assinatura: `viewerIsOwner = false` para tudo
  que é visual (cartão de compra, botão "Participar", modal com planos e
  métodos de pagamento).
- No topo, uma faixa simples (mesmo estilo do aviso de "Rascunho"):
  "Você está vendo como comprador. **Voltar à visão do criador**".
- O dono **não consegue pagar a si mesmo**: no modal, o botão final vira
  "Isso é uma prévia" (desabilitado). O servidor já recusa
  (`subscribe-server.ts:219`, "Você já tem acesso à sua própria área.");
  falta só um teste que cubra isso, se ainda não houver.
- Rascunho: também funciona em área não publicada, para o dono conferir antes
  de publicar.
- Atalho no painel: link "Ver como comprador" em `/painel/membros` ao lado de
  "Ver página".

**Arquivos:** `apps/web/src/app/[creator]/membros/page.tsx`,
`components/member-area/checkout/purchase-card.tsx`, `checkout-dialog.tsx`
(prop `previewOnly`), painel de membros.

**Testes:** unitário da função que decide o modo (`resolveViewerMode(isOwner,
searchParam)` em `lib/member-area/`), integração da recusa no subscribe.
Verificação: print logado como dono nas duas visões.

## 3. Pix Automático funcionando

Boa parte já está pronta (ver `docs/issue-25-area-de-membros/08-assinatura-pix.md`):
o checkout manda `methods: [method]`, a coluna `checkout_method` existe
(migration `20270117`), a cobrança guarda `payment_method` e o Pix libera o
dinheiro em 7 dias (cartão em 30). Tudo fica atrás de
`PIX_AUTOMATIC_ENABLED=false`.

**O que falta:**

1. **Liberação na AbacatePay (dono):** confirmar com o suporte
   (ajuda@abacatepay.com) que o Pix Automático está liberado na conta de
   produção. Sem isso a API responde "PIX Automático is not available for
   this store". Na sandbox já funciona.
2. **Aviso de débito recusado:** em `sync-server.ts` (~linha 950) o texto fala
   em "Atualize o cartão". Para assinatura Pix: "O banco recusou o débito.
   Confira a autorização do Pix Automático no app do seu banco." Ler o método
   da assinatura (`checkout_method` ou o da última cobrança).
3. **Parser do webhook:** `parseSubscriptionEvent` ainda não lê `rejectCode`.
   Guardar no evento (para log e para o aviso) — no Pix ele vem no lugar de
   `retryNumber`.
4. **Autorização cancelada no banco:** `pix_automatic_authorization_refused`
   já é traduzido para `pix_authorization_refused`; conferir com teste que o
   acesso vai até `active_until` e não há nova cobrança.
5. **Minhas assinaturas** (`my-memberships-list.tsx:289`): para assinatura
   Pix, mostrar "Pix Automático" no lugar do cartão e não mostrar "Trocar
   cartão"; o botão vira "Ver no app do banco" (texto) ou some.
6. **Ligar a flag:** `PIX_AUTOMATIC_ENABLED=true` primeiro em Preview, depois
   em Production (Vercel), só depois do item 1 e do teste na sandbox.

**Testes (TDD):**

- Parser: payload com `rejectCode` e com `pix_automatic_authorization_refused`.
- Sync: `payment_failed` de assinatura Pix gera o aviso com texto do banco;
  `cancelled` por autorização recusada mantém acesso até o fim do período.
- `resolveSubscribeMethod("pix", true)` já é coberto; somar o caso da flag
  desligada na rota.

**Verificação ponta a ponta (sandbox):**

- Assinar com Pix → QR → "Simular pagamento" → webhook cria a membership.
- Simular débito recusado → "Em atraso" e texto certo.
- Simular autorização cancelada → acesso até o fim do período.
- Cobrança Pix com `funds_available_at` = pago + 7 dias.

---

## Quem faz o quê

- Itens 1 e 2: visual (agy) com contrato de props escrito antes.
- Item 3: backend (Codex), com os testes acima.
- Claude: contrato, revisão, junta e prints.
- Dono: pedir a liberação do Pix Automático à AbacatePay e ligar a flag na
  Vercel.

## Pendências antes do PR

- Mocks do `gallery-mock.ts` (`previewPixEnabled`) saem antes do PR.
- Migrations novas, se houver, ficam para o dono aplicar.
