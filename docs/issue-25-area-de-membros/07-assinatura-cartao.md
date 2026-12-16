# 07. Assinatura da área de membros com cartão (assinaturas da AbacatePay)

**Objetivo:** o fã assina um plano da área de membros, **mensal** ou
**anual**, pagando com cartão no **checkout de assinatura da AbacatePay**. A
AbacatePay guarda o cartão, cobra a cada ciclo e tenta de novo quando falha;
a Vippin só reage aos webhooks, mantém a `membership` em dia e repassa ao
criador pelo saque.

Resolve a **D1** (cobrança recorrente). Usa como base a issue
[#43](https://github.com/vippinbuilding-beep/nextjs-application/issues/43),
mas troca o desenho dela (cobrança transparente com `cardToken` e
recorrência feita por nós) pelo **sistema de assinaturas nativo**. O que muda
em relação à #43 está na seção 1.

O Pix Automático é o mesmo fluxo com `PIX` nos métodos e entra no
[08](08-assinatura-pix.md), quando a AbacatePay liberar.

## 0. Como funcionam as assinaturas da AbacatePay (doc v2, lida em 12/12/2026)

Fontes: `pages/cobrar/assinaturas`, `pages/subscriptions/{create,get,list,cancel}`,
`pages/products/create`, `pages/webhooks/events/subscriptions`,
`pages/notificacoes/webhooks`, `pages/notificacoes/seguranca`,
`pages/customer-portal/create`, `pages/vender/reembolsos`,
`pages/comecar/modo-teste`, `pages/comecar/taxas`.

- **Produto com ciclo** (`POST /v2/products/create`): `externalId` único,
  `name`, `price` (centavos), `currency: "BRL"`, `cycle` (`MONTHLY`,
  `ANNUALLY`, ...). **Não tem update**: preço novo = produto novo
  (`POST /v2/products/delete` apaga de vez: testado, ver seção 6; **não
  apagamos** produto de plano).
- **Cliente** (`POST /v2/customers/create`): só `email` é obrigatório; casa
  por CPF, e-mail ou celular e devolve o existente.
- **Checkout de assinatura** (`POST /v2/subscriptions/create`): `items`
  (**um** produto com ciclo, `quantity: 1`), `methods: ["CARD"]`,
  `customerId`, `externalId`, `metadata`, `completionUrl`, `returnUrl`,
  `retryPolicy` `{ maxRetry 1–10, retryEvery 1–30 dias }` (só pela API),
  `card.maxInstallments` (1–12, só semestral/anual). Devolve um `bill_...`
  com **`url` hospedada**: o cartão é digitado na página da AbacatePay, nunca
  na nossa. Pago o 1º ciclo, nasce a assinatura `subs_...`.
- **Ciclo de vida**: `ACTIVE` → `CANCELLED` (final, não reativa; assinar de
  novo = checkout novo). Falha de cobrança **não muda o status**: a
  assinatura segue `ACTIVE` durante as novas tentativas.
- **Renovação**: automática no cartão salvo, na data fixada na contratação.
  Cada tentativa que falha → `subscription.payment_failed`; acabaram as
  tentativas → `subscription.cancelled` (`max_payment_retries_exceeded`).
- **Cancelar pela API** (`POST /v2/subscriptions/cancel { id }`): sempre
  **imediato** (`NOW`). Pelo **portal do cliente** o pagador cancela para o
  fim do ciclo (`NEXT_CYCLE`), troca o cartão e pede reembolso.
- **Portal do cliente** (`POST /v2/customer-portal/create { customerId,
  checkoutId }`): devolve uma `url`; o pagador entra com código por e-mail.
  **Trocar o cartão só existe pelo portal** (e, se houver cobrança em nova
  tentativa, ela já sai no cartão novo).
- **Webhooks** (`{ id: "log_...", event, devMode, data: { subscription,
  customer, checkout, payment, payerInformation } }`):
  `subscription.completed` (1º pagamento), `subscription.renewed` (cada ciclo
  pago), `subscription.payment_failed`, `subscription.cancelled`
  (`cancelledDueTo`: `null` = lojista; `"Cancelada pelo cliente no portal…"`
  = `NEXT_CYCLE`; `"Cancelada pelo reembolso pedido pelo cliente no portal"`,
  `max_payment_retries_exceeded`, `dispute_opened`, `"Conta encerrada"` =
  `NOW`), `subscription.plan_changed`. Cada ciclo pago **também** dispara
  `checkout.completed` com `frequency: "SUBSCRIPTION"`: a doc manda tratar só
  o `subscription.*`. Sem ordem garantida; deduplicar pelo `id` do evento.
  O `data.checkout.id` (`bill_`) e o `externalId` são os mesmos em todas as
  renovações.
- **Segurança do webhook**: secret em `X-Webhook-Secret` (e na query) **e**
  `X-Webhook-Signature` = base64(HMAC-SHA256(corpo bruto, chave pública fixa
  da AbacatePay)). A rota de hoje só confere o secret.
- **Reembolso**: "cobranças de assinatura não podem ser reembolsadas pela API
  de reembolso". Caminhos: o pagador pede no portal (cancela na hora) ou a
  equipe estorna pelo painel. Cartão já liquidado só volta por Pix manual.
- **Liberação**: em produção, sem a liberação da conta a API responde
  "Subscription is not available for this store". Em modo de teste funciona.
- **Modo de teste**: cartão `4242 4242 4242 4242` aprova; `…0002`, `…0069`,
  `…0127` recusam.
- **Sem SDK com assinaturas atualizadas**: o `@abacatepay/types` 2.0.3
  instalado tem um modelo antigo. Seguimos com `fetch` no gateway, como o
  resto.

## 1. O que muda em relação à issue #43

| Na #43 | Aqui | Por quê |
|---|---|---|
| Cobrança transparente (`/transparents/create`, `method: "CARD"`) e `abacatepay.js` na nossa tela | **Checkout de assinatura hospedado** | O cartão não passa pela Vippin; não há formulário de cartão para manter nem tema do iframe. |
| Recorrência própria: `cardToken` salvo + cron que cobra | **A AbacatePay cobra** e avisa por webhook | Sem `card_token` no banco, sem cron de cobrança, sem risco de cobrar duas vezes. |
| `retry` D+1/D+3/D+7 feito por nós | `retryPolicy` da AbacatePay (`maxRetry: 4`, `retryEvery: 2`) | Mesmo efeito, configurado na criação. |
| Plano anual em 2x a 12x, juros calculados por nós (`card-fees`, `installmentOptions`) | **Anual sem parcelamento** (`card.maxInstallments: 1`) | Decisão do produto. Cai o cálculo de juros, o seletor de parcelas e as decisões 2 e 3 da #43. |
| Anual não renova sozinho no MVP | **Anual renova sozinho** (produto `ANNUALLY`) | Vem pronto da assinatura nativa. |
| Trocar cartão com o nosso painel de cartão | **Portal do cliente da AbacatePay** | É o único jeito de trocar o cartão de uma assinatura nativa. |
| Reembolso do arrependimento pela API | **Pelo portal** (o membro pede lá) ou pela equipe no painel | A API de reembolso não aceita cobrança de assinatura. Reagimos ao `subscription.cancelled`. |
| `membership_charges` com `installment_count`, `buyer_interest_cents` | Sem essas colunas; uma linha por ciclo pago, chave `abacate_payment_id` | Não há parcela nem juros. |
| `has_membership_access` "não muda" | **Muda**: `status in ('ativa', 'inadimplente')` | Para o inadimplente manter acesso durante as novas tentativas. |
| `GET /transparents/check` para status | `GET /v2/subscriptions/get` e `/list` | O `check` é só Pix. |
| Painel genérico de cartão para reaproveitar no físico | Fora daqui | O físico ainda vai precisar do checkout transparente; isso fica na issue dele. |

Continuam valendo da #43: D+30 no cartão, reembolso só total, liquidado =
Pix manual pelo painel, taxa perdida no estorno fica com a plataforma no
MVP, chargeback semiautomático (repasse trava, time avisado), 7 dias de
arrependimento antes de liberar o repasse, avisos pela `email_outbox` e
notificações.

## 2. Decisões

| ID | Tema | Decisão / proposta |
|---|---|---|
| D8 | Formas de pagamento | Cartão em mensal e anual, **sem parcelamento**. Pix Automático no 08. |
| D9 | Anual no Pix à vista (pergunta 3 da #43) | **Proposta: não no v1.** O anual nativo é recorrente; Pix à vista seria uma compra avulsa de 12 meses com outro fluxo. Entra com o Pix Automático (08), que cobre mensal e anual. |
| D10 | Faixa do preço anual (pergunta 2 da #43) | Entre 10× e 12× o mensal (desconto de até 2 meses), dentro da D7 vezes 12. Mostrado como "economize X%". |
| D11 | Taxa do cartão (pergunta 1 da #43) | Sai da parte do criador, como a taxa fixa do Pix. Usar o `data.payment.platformFee` do webhook (testado: vem em toda cobrança). Sem tabela de taxas no código. |
| D12 | Taxa da plataforma (pergunta 4 da #43) | A mesma porcentagem de hoje (`splitAmount`). |
| D13 | Cancelamento pelo membro | Botão "Cancelar assinatura" na Vippin chama a API (imediato na AbacatePay, para de cobrar), **mas o acesso fica até o fim do período pago** (`active_until`). Quem cancela pelo portal (`NEXT_CYCLE`) tem o mesmo resultado. |
| D14 | Falha na renovação | `retryPolicy: { maxRetry: 4, retryEvery: 2 }` (cerca de 6 dias). Durante as tentativas: `inadimplente`, aviso com "Trocar cartão" (portal), acesso até o fim do período + 10 dias de carência (a janela das tentativas, 4 × 2 dias, mais 2 de folga). Esgotou: a AbacatePay cancela, a membership expira. |
| D15 | Preço do plano mudou | Quem já assina mantém o valor (o produto antigo continua ligado à assinatura); só novos assinantes pagam o novo. Avisar no editor. Sem `change-plan` no v1. O produto antigo **não é apagado** na AbacatePay (só marcado `archived_at` no nosso banco): apagar some com ele ("Product not found") e não sabemos se a renovação de quem já assina continua. |
| D16 | Criador remove membro pagante / tira a área do ar | Cancela a assinatura na AbacatePay (confirmação explicando). Arquivar plano não cancela quem já assina. |
| D17 | Arrependimento (7 dias) | O membro pede pelo portal ("Pedir reembolso" em `/my-memberships` abre o portal). O `cancelled` com motivo de reembolso corta o acesso na hora e estorna o lançamento do criador. Validar com o jurídico se o caminho pelo portal basta. |
| D18 | Troca de mensal ↔ anual | Fora do v1 (pede `change-plan`, que só aplica no próximo ciclo). Cancelar e assinar de novo. |

## 3. Banco

Datas `20261219`/`20261220` estão reservadas no [README](README.md) para as
gravações (PRs 4 e 5). Quem sair primeiro fica com a data; os outros avançam.
**Nunca dois arquivos com o mesmo `YYYYMMDD`**; conferir a `develop` antes.

### `…_member_plan_billing.sql`
- [ ] `member_plans.annual_price_cents int null` (nulo = sem anual) + CHECK de
      faixa (D10, comparado com `price_cents` por trigger ou CHECK).
- [ ] `member_plan_products` (só service role): `id`, `plan_id`, `interval`
      (`month` | `year`), `price_cents`, `abacate_product_id` (único),
      `created_at`, `archived_at`. Único parcial `(plan_id, interval) where
      archived_at is null`: um produto vigente por plano e intervalo.

### `…_member_subscriptions.sql`
- [ ] `memberships.source in ('manual','subscription')`; `status` ganha
      `'inadimplente'`; ajustar `memberships_canceled_at_matches_status`.
- [ ] `member_subscriptions`: `id` (vai como `externalId`), `membership_id`
      (nulo até o 1º pagamento), `area_id`, `plan_id`, `user_id`,
      `creator_id`, `interval`, `amount_cents` (travado na contratação, D15),
      `product_id` (→ `member_plan_products`), `status` (`pendente` | `ativa` |
      `inadimplente` | `cancelada` | `expirada`), `abacate_checkout_id`
      (único), `abacate_subscription_id` (único), `abacate_customer_id`
      (o da **assinatura**, lido do `subscriptions/get`: pode ser diferente
      de qualquer cliente que a gente crie, ver seção 6), `checkout_url`,
      `checkout_expires_at`, `current_period_end`, `cancel_reason`,
      `canceled_by` (`membro` | `criador` | `sistema` | `abacatepay`),
      `canceled_at`, timestamps.
- [ ] Único parcial `(area_id, user_id) where status in ('pendente','ativa','inadimplente')`.
- [ ] `membership_charges`: `id`, `subscription_id`, `membership_id`,
      `area_id`, `creator_id`, `user_id`, `abacate_payment_id` (**único**),
      `amount_cents`, `gateway_fee_cents`, `platform_fee_cents`,
      `creator_net_cents`, `period_start`, `period_end`, `status` (`paid` |
      `refunded` | `disputed`), `paid_at`, `funds_available_at`
      (`paid_at + 30 dias`), `dispute_status` (`none` | `open` | `won` |
      `lost`), `transfer_status` (mesmos valores de `orders`), `refunded_at`,
      `created_at`. CHECK `creator_net_cents = amount_cents -
      gateway_fee_cents - platform_fee_cents`.
- [ ] `payment_webhook_events`: `id` (pk, `log_...`), `event`, `received_at`,
      `processed_at`, `last_error`.
- [ ] `private.has_membership_access`: `m.status in ('ativa','inadimplente')`
      (o prazo continua em `active_until`). Revisar policies da comunidade e
      dos eventos que leiam `memberships.status` direto.
- [ ] RLS: membro lê as próprias assinaturas e cobranças; criador lê as da
      área; **nenhuma escrita pelo browser**.

### `…_membership_billing_notification_types.sql`
- [ ] `membership_subscribed`, `membership_renewed`,
      `membership_payment_failed`, `membership_expired`,
      `membership_canceled`, `membership_refunded`,
      `creator_new_subscriber`, `creator_subscriber_canceled`.

### Testes
- [ ] `supabase/tests/member_subscriptions_rls.sql` (termina em `rollback`):
      membro não lê de outro; criador não escreve; browser não insere;
      `member_plan_products` e a inbox invisíveis;
      `inadimplente` com `active_until` futuro tem acesso, passado não.

## 4. Código

### 07a: core, gateway e webhook
- [ ] `@vippin/core/models/member-subscription` (assinatura, cobrança, status).
- [ ] `@vippin/core/domain/member-subscription`: `activeUntilFromPeriodEnd(
      currentPeriodEnd)` (a API manda só a data, `"2027-01-12"`: vira o fim
      desse dia em America/Sao_Paulo) e `computeActiveUntil(paidAt, interval)`
      como reserva (+1 mês ou +1 ano; dia 31 → último dia do mês),
      `RENEWAL_GRACE_DAYS = 7`, `REFUND_WINDOW_DAYS = 7`,
      `CARD_SETTLEMENT_DAYS = 30`, labels pt-BR de status e de
      `cancelledDueTo`, `canSubscribe(...)`.
- [ ] `@vippin/core/domain/member-area.ts`: `validateMemberPlanAnnualPrice`,
      `annualSavingsPercent`.
- [ ] `@vippin/core/payments/subscription-gateway.ts`:
      `createRecurringProduct`,
      `createSubscriptionCheckout`, `getSubscription`, `listSubscriptions`
      (por `checkoutId`), `cancelSubscription`, `createCustomerPortalUrl`.
- [ ] `packages/supabase/src/infrastructure/abacatepay/`: extrair o
      `request()` do `AbacatePayGateway` para `abacatepay-client.ts`;
      `abacatepay-subscription-gateway.ts` com os endpoints da seção 0;
      `getSubscriptionGateway()` no `payment-factory.ts`.
- [ ] Webhook `api/webhooks/abacatepay/route.ts`, para **todos** os eventos:
      corpo bruto → `X-Webhook-Signature` + secret em tempo constante (401 se
      falhar) → grava na inbox `payment_webhook_events` (`on conflict do
      nothing`) → processa → marca `processed_at`. **Só pula evento com
      `processed_at` preenchido**: se o processamento falha, responde 500 e a
      AbacatePay reenvia o mesmo `log_` (testado: ~5 s depois), que tem que
      ser processado de novo. `subscription.*` → sync (abaixo);
      `checkout.completed` com `frequency = "SUBSCRIPTION"` → ignorar (ele
      pode chegar **antes** do `subscription.completed`: testado no Pix); o
      resto segue como hoje.

### 07a: feito (commit da entrega)
- Migrations `20261219` a `20261221`, aplicadas no banco de dev. Grants
  explícitos (o browser só lê assinaturas e cobranças, sem o cliente da
  AbacatePay; produtos e caixa de webhooks só a service role).
- CHECKs extras: assinatura sempre com `active_until`; `inadimplente` só com
  `source = 'subscription'`. Exclusão de perfil/área apaga tudo em cascata.
- Caixa de webhooks com payload e reserva atômica
  (`claim_payment_webhook_event`, reserva de 90 s, rota com `maxDuration`
  60): entrega simultânea do mesmo evento → 503 (a AbacatePay reenvia 5xx,
  não 4xx);
  falha libera a reserva e a nova tentativa roda de novo; se a caixa não
  existir (deploy antes da migration), processa sem ela.
- A assinatura HMAC também vem no `transparent.completed` (conferido na
  sandbox), então vale para todos os eventos.
- Status de assinatura desconhecido vira `unknown` (nunca "cancelada").
- Testes: `apps/web/supabase/tests/member_subscriptions_rls.sql`.

### 07b: compra
Entrou aqui (era do 07c) a **ativação**: sem ela o checkout pago não vira
membership. `lib/member-subscriptions/sync-server.ts` →
`syncMemberSubscription` trata `subscription.completed`/`renewed` (webhook)
e o polling da página de volta: relê na AbacatePay, cria/atualiza a
membership (`source = 'subscription'`, `active_until` = fim do período),
registra a cobrança (`membership_charges`, taxas do `platformFee` + a
porcentagem da Vippin), guarda o cartão para exibir (migration
`20261222_member_subscription_card.sql`) e notifica membro e criador uma
vez só (transição atômica de `pendente`). Falha, cancelamento, portal e
cron continuam no 07c.

- [ ] Editor de planos: validar **preço mensal e anual juntos** (o CHECK
      `member_plans_annual_price_range` recusa mudar só a mensalidade se o
      anual sair de 10×–12×), com mensagem em pt-BR.
- [ ] Editor de planos: "Oferecer plano anual" + preço anual, "economize X%",
      aviso da D15 ao mudar preço; troca o texto do "a cobrança chega em breve".
      Salvar preço novo **não** chama a AbacatePay (o produto é criado sob
      demanda no primeiro checkout).
- [ ] `/@slug/membros`: "Assinar" com a escolha mensal/anual (quando há anual).
      Texto: "R$ X por mês (ou por ano), no cartão, renova automaticamente,
      cancele quando quiser". Exige login. Membro → "Seu plano".
- [ ] `POST /api/member-plans/[id]/subscribe` (`{ interval }`): valida área
      `active`, plano ativo, anual existe, não é o criador, sem membership
      ativa (manual ou paga) nem assinatura viva, criador com dados para
      receber (`no_payout_details`). Reaproveita a `pendente` cujo checkout
      não venceu. Garante o produto vigente (cria se faltar ou se o preço
      mudou, `externalId: plan:<id>:<interval>:<preço>`; o `externalId`
      repetido dá 400, então procurar pelo `externalId` antes de criar), cria
      a `member_subscriptions` `pendente` e o
      checkout (`methods: ["CARD"]`, `externalId` = id da linha,
      `metadata.memberSubscriptionId`, `retryPolicy` da D14,
      `card.maxInstallments: 1` no anual, `completionUrl`
      `/@slug/membros/assinatura/[id]`, `returnUrl` `/@slug/membros`).
      Sem `customerId` (a página da AbacatePay pede nome, CPF, e-mail,
      telefone e endereço de qualquer jeito). O `externalId` repetido devolve
      o **mesmo** checkout, então um retry depois de timeout não duplica.
      Devolve a `url`; a tela redireciona.
- [ ] Página de retorno `/@slug/membros/assinatura/[id]` (protegida,
      `loading.tsx`): aguardando (indicador pequeno) → ativa ("Entrar na
      comunidade") ou não concluída ("Tentar de novo"). Polling em
      `GET /api/member-subscriptions/[id]/status`, que chama o sync se ainda
      estiver `pendente`. O `completionUrl` não prova pagamento.
- [ ] `/my-memberships`: plano, mensal/anual, valor, cartão (`Visa final
      4242`, do `payerInformation`), próxima cobrança ou "acesso até dd/mm",
      histórico de cobranças; "Gerenciar pagamento" (portal) e "Cancelar
      assinatura" (`Dialog`).
- [ ] `/painel/membros`: etiqueta "Assinatura mensal/anual" ou "Manual",
      "Pagamento em atraso", "Cancela em dd/mm".

### 07c: ciclo de vida (feito)
- [x] `lib/member-subscriptions/sync-server.ts` → `syncMemberSubscription(id, event?)`
      relê na AbacatePay e trata todos os `subscription.*`:
  - `completed` / `renewed`: como no 07b. Sem pagamento no evento (polling,
    cron), assinatura em curso só muda se a AbacatePay mostra um período
    **novo** e há cobrança registrada para ele; sem cobrança, nada muda e um
    ALERTA pede conferência (o período pode ser um ciclo ainda em tentativa,
    com o aviso de falha perdido).
  - `payment_failed`: assinatura e membership `inadimplente`, acesso até o fim
    do período + 10 dias, aviso ao membro na transição (uma vez por ciclo).
    Falha com o período pago a mais de 10 dias é de um ciclo já renovado
    (evento fora de ordem) e é ignorada.
  - `cancelled` (ou a releitura mostra cancelada): grava motivo e autor.
    Reembolso, disputa e conta encerrada cortam o acesso na hora; o resto vai
    até o fim do **último período pago que registramos** (o período da
    AbacatePay pode ser um ciclo nunca pago, ex.: tentativas esgotadas).
    Avisa o membro; avisa o criador quando foi o membro. Assinatura que nós
    já cancelamos só registra a cobrança que vier no evento, mas se o motivo
    é reembolso ou disputa (o membro cancelou e depois pediu o reembolso no
    portal) o acesso acaba na hora, a não ser que outra assinatura viva da
    mesma pessoa sustente a membership (assinou de novo depois). Se esse reembolso não gerar um novo
    `subscription.cancelled`, o sinal virá do evento de reembolso (07d).
  - A linha da assinatura muda antes da membership, condicionada ao status
    lido: um encerramento no meio do caminho (criador removeu, área saiu do
    ar) não é desfeito; a releitura segue pelo caminho do encerrado.
  - Cobrança que entra numa assinatura que nós já cancelamos (renovação
    cobrada pouco antes): se foi o membro que cancelou, o acesso vai até o fim
    do período pago; se foi o criador ou o sistema, ALERTA de reembolso manual.
  - Checkout já encerrado (`expirada`) e pago mesmo assim não ativa quando o
    criador encerrou a tentativa (`cancel_reason` "Encerrado pelo criador:"),
    a área está fora do ar ou a pessoa já tem acesso manual: registra a
    cobrança, cancela na AbacatePay e alerta para o reembolso manual, como a
    assinatura duplicada.
  - `plan_changed` / `trial_started`: só log.
- [x] `POST /api/member-subscriptions/[id]/cancel` (membro): cancela na
      AbacatePay, `canceled_by = 'membro'`, acesso até o fim do período (D13),
      avisa o criador. Repetir é sucesso.
- [x] `POST /api/member-subscriptions/[id]/portal`: devolve a `url` do portal
      (POST em vez de GET: cria o link na hora). Em Minhas áreas: "Gerenciar
      pagamento" ("Trocar cartão" quando inadimplente) e "Cancelar assinatura"
      com confirmação.
- [x] Remover membro, "Devolver acesso" e adicionar membro manual cancelam a
      assinatura viva na AbacatePay antes (D16); se a API falhar, nada muda e
      o criador vê o erro.
      Um checkout pendente confirmado no meio do caminho é cancelado também.
- [x] Tirar a área do ar passa por `PATCH /api/member-area/status`: confirma
      com o número de assinaturas, tira do ar e cancela; se a AbacatePay
      falhar, o cron completa.
- [x] O sync não mexe em membership manual.
- [x] Cron `daily-payments` → `reconcileMemberSubscriptions()`
      (`reconcile-server.ts`): reprocessa a caixa (eventos com reserva
      vencida, pela mesma RPC de reserva), expira checkout pendente com mais de
      24 h (relendo antes), relê assinaturas no fim do período, cancela
      assinaturas de área fora do ar e expira memberships vencidas (com aviso).
      O processamento dos eventos saiu da rota para
      `lib/payments/abacatepay-events.ts`.
- [ ] `api/dev/simulate-payment` para assinatura: **não feito**. O modo de
      teste não avança o período, então uma renovação simulada não testaria a
      extensão do acesso; os testes chamam o sync com eventos montados.
- Para o 07d: reembolso e disputa já cortam o acesso, mas a cobrança ainda
  não é marcada `refunded`/`disputed` nem o repasse travado.

### 07d: repasse, reembolso e disputa (feito)
- [x] Migration `20261223_membership_charges_payout.sql`:
      `abacate_transfer_id` e `transfer_error` na `membership_charges` (como em
      `orders`); `sent` exige a transferência; o browser lê as cobranças por
      lista de colunas (o repasse do criador fica de fora).
- [x] `lib/payments/membership-payouts.ts`: o saque (`creator-withdraw.ts`),
      o saldo (`/api/creator/payout-balance`) e as novas tentativas
      (`retry-failed-payments.ts`) somam as cobranças `paid`, liberadas
      (`funds_available_at <= now()`, D+30 no cartão) e com
      `dispute_status in ('none','won')`.
- [x] `creator-withdraw-card.tsx`: "Aguardando liberação do cartão" com o
      valor, o número de cobranças e a próxima data; "N assinaturas" na
      composição do saldo; a explicação das taxas cita a assinatura.
- [x] `charge-reversal-server.ts`: reembolso → cobrança `refunded`, repasse
      `refunded` (se ainda não saiu), aviso `membership_refunded`; disputa →
      `disputed`/`open`, repasse `held`; disputa perdida (`checkout.lost`) →
      `lost`, repasse `refunded`. Repasse já enviado não muda e gera ALERTA
      para cobrar do criador (manual no MVP). Idempotente.
- [x] Entradas: `subscription.cancelled` com motivo de reembolso ou
      `dispute_opened`, e `checkout.refunded` / `checkout.disputed` /
      `checkout.lost` com `frequency: "SUBSCRIPTION"` (formato não visto na
      sandbox: o parser lê só o necessário). O `checkout.refunded` corta o
      acesso só de assinatura já cancelada (estorno avulso pela equipe numa
      assinatura que segue cobrando não tira o acesso).
- [ ] Disputa ganha: não há evento; a equipe ajusta à mão (`status =
      'paid'`, `dispute_status = 'won'`, `transfer_status = 'pending'`) e o
      repasse segue no próximo saque.
- [ ] Painel da AbacatePay (produção): assinar `subscription.*` e
      `checkout.refunded` / `checkout.disputed` / `checkout.lost`.

## 5. Pronto quando

- [ ] Modo de teste: assina o mensal com `4242…` no checkout da AbacatePay,
      volta para a Vippin, entra na comunidade; webhook repetido + polling ao
      mesmo tempo criam uma membership e uma cobrança só.
- [ ] Anual: checkout sem opção de parcelas, `active_until` daqui a um ano.
- [ ] Recusado (`…0002`): nada é criado; "Tentar de novo" reaproveita ou cria
      outro checkout.
- [ ] Renovação simulada estende `active_until` e gera uma cobrança nova;
      falha simulada deixa "Em atraso" com acesso; tentativas esgotadas
      expiram o acesso.
- [ ] Cancelar pela Vippin para a cobrança na AbacatePay e mantém o acesso até
      o fim do período; cancelar pelo portal dá o mesmo resultado.
- [ ] Reembolso pelo portal corta o acesso na hora e tira o valor do saldo do
      criador.
- [ ] Cobrança entra no saldo do criador só depois de D+30.
- [ ] Criador remove membro pagante → assinatura cancelada na AbacatePay.
- [ ] Webhook com assinatura HMAC inválida → 401.
- [ ] Claro/escuro e celular na página de membros, na página de retorno e em
      `/my-memberships`.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm build` (tamanho de `/@slug/membros`).

## 6. Antes de codar (fora do código)

- [ ] Ativar o cartão na conta (D+30, nome na fatura) e pedir a liberação das
      **assinaturas** (produção).
- [ ] Chave de API com `PRODUCT:CREATE/DELETE`,
      `SUBSCRIPTION:CREATE/READ/DELETE`, `CHECKOUT:CREATE` (portal).
- [x] Testado na sandbox (12/12/2026, pelo MCP da AbacatePay e pelo
      checkout no navegador). Resultados:
  - `products/create` com `externalId` repetido → `400 Product with
    externalId already exists`.
  - `subscriptions/create` com `externalId` repetido → devolve o **mesmo**
    `bill_` (idempotente, mesmo com outros parâmetros).
  - `metadata` aceita números e volta igual no `subscriptions/checkouts/get`.
  - Mensal com `card.maxInstallments > 1` → `400 Card installments are only
    available for semiannual and annual subscriptions`. O padrão já é 1; no
    anual com `maxInstallments: 1` o checkout não mostra parcelas.
  - Mensal e anual no mesmo checkout → `400 All products in a subscription
    checkout must share the same billing cycle`.
  - `methods: ["PIX"]` e `["CARD","PIX"]` aceitos na sandbox (com
    `retryPolicy`).
  - O checkout hospedado pede **dados pessoais (nome, CPF/CNPJ, e-mail,
    telefone) e endereço** antes do cartão, mesmo com `customerId`.
  - A assinatura nasce com o cliente **dos dados digitados no checkout**, não
    com o `customerId` enviado. O portal só funciona com o
    `subscription.customerId` (o outro dá `400 Customer has no payment for
    this checkout`, que também é o erro antes do 1º pagamento).
  - Pago, o checkout redireciona para o `completionUrl` **exato** (sem
    parâmetros): o nosso id tem que estar no caminho.
  - `subscriptions/get` (por `id` ou pelo `externalId` do checkout) traz
    `checkoutId`, `customerId`, `amount`, `status`, `method`, `retryPolicy`,
    `currentPeriodStart`, `currentPeriodEnd`, `nextChargeAt` (datas sem hora).
    Mensal: 12/12 → 12/01; anual: 12/12/2026 → 12/12/2027.
  - Não encontrada → `400 Subscription not found` (400, não 404).
  - Cartão recusado (`4000…0002`): a página mostra "Tivemos um problema ao
    tentar processar o seu pagamento" + "Tentar novamente"; o checkout segue
    `PENDING` e nenhuma assinatura é criada.
  - `subscriptions/cancel` → `CANCELLED`, mantém `currentPeriodEnd`, zera
    `nextChargeAt`. Cancelar de novo → `400 Subscription doesn't exists or not
    active.`
  - `checkouts/refund` com o `bill_` de assinatura → `400 Cobranças de
    assinatura não podem ser reembolsadas pela API v2.` (confirma a D17).
  - `platformFee: 100` no checkout de R$ 9,90 e no de R$ 99,00. O relatório de
    taxas vem vazio na sandbox: a taxa real só em produção.
  - Produto pode ser apagado depois de ter assinaturas (testado com elas já
    canceladas; com assinatura ativa não testado).
- [x] Webhooks testados na sandbox (12/12/2026, webhook temporário →
      túnel → receptor local, já removidos). Pagamento e cancelamento de uma
      assinatura mensal de R$ 14,90 geraram, nesta ordem:
      `subscription.completed`, `checkout.completed` (60 ms depois,
      `frequency: "SUBSCRIPTION"`) e, no cancelamento pela API,
      `subscription.cancelled`.
  - Cabeçalhos: `User-Agent: AbacatePay/1.0.1`, `X-Webhook-Secret` (e o
    mesmo valor em `?webhookSecret=`) e `X-Webhook-Signature`. **A assinatura
    confere**: base64(HMAC-SHA256(corpo bruto, chave pública da página de
    segurança)) bateu nos três eventos.
  - `data.subscription`: `id`, `amount`, `currency`, `method`, `status`,
    `frequency` (`MONTHLY`), `createdAt`, `updatedAt`, `canceledAt`,
    `cancelPolicy`, `cancelledDueTo`. **Sem `currentPeriodEnd`**: o sync
    precisa do `subscriptions/get`.
  - `data.checkout`: `id` (`bill_`), `externalId` (o nosso id), `metadata`
    **igual ao enviado** (número continua número), `platformFee`, `items`.
  - `data.payment`: `id` (`card_...`, um por cobrança: é a chave
    `abacate_payment_id`), `externalId` (= o do checkout), `amount`,
    `paidAmount`, **`platformFee`** (113 numa cobrança de 1490: é a taxa
    da AbacatePay, usar em `gateway_fee_cents`), `status` (`APPROVED`),
    `receiptUrl`, `metadata: {}` (vazio: ler o nosso id do
    `data.checkout`).
  - `data.payerInformation.CARD`: `number` (últimos 4) e `brand` (`VISA`):
    é daí que sai o "Visa final 4242".
  - `data.customer`: o cliente casado pelos dados do checkout (aqui casou
    pelo e-mail com um cliente criado antes); `taxId` mascarado.
  - `subscription.cancelled` pela API: `cancelPolicy: "NOW"`,
    `cancelledDueTo: null`, e **traz o último pagamento em `data.payment`**:
    o sync não pode criar cobrança a partir desse evento (o único em
    `abacate_payment_id` já protege).
  - A rota atual (`api/webhooks/abacatepay`) responde 200 para esses eventos
    sem fazer nada (não acha `orderId` nem `askMeQuestionId`), então ligar
    os eventos de assinatura antes do 07 não quebra nada.
- [x] Segunda rodada na sandbox (12/12/2026, mesmo método, receptor
      respondendo 500 na primeira entrega de cada evento):
  - **Nova tentativa**: depois do 500, a AbacatePay reenviou cada evento
    ~5 s depois, com o **mesmo** `id` (`log_...`) e a mesma assinatura HMAC.
    As 12 entregas (incluindo as repetidas) passaram na verificação.
  - **Ordem**: no Pix, `checkout.completed` chegou 75 ms **antes** do
    `subscription.completed`; no cartão, depois.
  - **Pix Automático funciona na sandbox** (`methods: ["PIX"]`, botão
    "Pagar com Pix" → QR → "Simular pagamento"): assinatura `method: "PIX"`,
    pagamento `pix_char_...` com `status: "PAID"` e `platformFee: 80`;
    `payerInformation.PIX` traz `name`, `taxId` mascarado e
    `isSameAsCustomer`.
  - **No Pix, `nextChargeAt` é 3 dias antes do `currentPeriodEnd`** (anual:
    cobrança em 09/12/2027, período até 12/12/2027). O acesso segue o
    `currentPeriodEnd`, nunca o `nextChargeAt`.
  - **Taxa do cartão observada**: `platformFee` 113 em 1490 e 130 em 1990,
    o que bate com ~3,4% + R$ 0,60. Pix: R$ 0,80 fixo. Valores da sandbox;
    o código lê o `platformFee` de cada pagamento e não calcula nada.
  - **Apagar produto com assinatura ativa**: o produto some ("Product not
    found"; novo checkout com ele dá "No products found"), a assinatura
    continua `ACTIVE` com `nextChargeAt`. A renovação sem o produto não deu
    para testar, daí a regra de não apagar (D15).
  - **`externalId` de checkout já pago**: `subscriptions/create` devolve o
    checkout pago (`status: PAID`). Assinar de novo exige `externalId` novo
    (um por tentativa, como o plano já faz).
  - **Checkout pago ou apagado**: a URL mostra "Não encontramos este link".
    O apagado continua `PENDING` no `subscriptions/checkouts/get`: o nosso
    status (`expirada`) é a fonte da verdade.
  - Padrões confirmados: sem `retryPolicy` → `maxRetry: 3`, `retryEvery: 1`;
    anual sem `card` → `maxInstallments: 1`.
  - `subscription.cancelled` pela API: igual no cartão e no Pix
    (`cancelPolicy: "NOW"`, `cancelledDueTo: null`, último pagamento em
    `data.payment`).
- [ ] Ainda não testado (precisa do tempo passar ou de e-mail real):
      renovação (`subscription.renewed`), `payment_failed`, cancelamento e
      reembolso pelo portal (o login manda código por e-mail), chargeback e
      a recusa do débito no Pix Automático. Perguntar ao suporte como
      simular renovação e falha; testar o portal com um e-mail do time.
- [ ] Webhook "SandBox" (`development.vippin.com.br`) só assina
      `transparent.completed`: somar `subscription.*` e `checkout.*` quando
      o 07 for para `development`. (O de `www.vippin.com.br` que aparecia na
      lista não aparece mais.)
- [x] Confirmado (12/12/2026): o **D+30 vale para as cobranças de
      assinatura**, e a **taxa da assinatura é a mesma da compra avulsa**
      (cartão em 1x e Pix). O `funds_available_at = paid_at + 30 dias` e o
      uso do `data.payment.platformFee` ficam como estão.
- [ ] Perguntar ao suporte: a renovação continua se o produto for apagado?
      Bloqueio de 10% por 40 dias vale para assinatura? Taxa de chargeback?
      Como simular renovação e falha na sandbox?
- [ ] Jurídico: arrependimento pelo portal (D17) e texto de renovação
      automática.
