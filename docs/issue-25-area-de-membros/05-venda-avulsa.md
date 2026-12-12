# 05. Venda avulsa de gravação

**Objetivo:** não membro compra a gravação de um evento com Pix e ganha acesso
só a ela. Desenho copiado do "Me pergunte" (tabela própria + metadata na
cobrança + finalize idempotente).

Bloqueado por: **D4** (taxa) e **D6** (reembolso).

## 1. Banco

### `20261219_recording_purchases.sql`
- [ ] `recording_purchases`: `id`, `recording_id`, `event_id`, `creator_id`,
      `buyer_id`, `amount_cents`, `platform_fee_cents`, `creator_amount_cents`
      (se o saque único ainda não existir, ver D4), `status`
      (`pending` | `paid` | `expired` | `refunded`), `abacate_charge_id`,
      `transfer_status` (mesmos valores de `ask_me_questions`), `paid_at`,
      timestamps.
- [ ] Índice único parcial `(recording_id, buyer_id) where status = 'paid'`
      (não comprar duas vezes); reaproveitar `pending` existente.
- [ ] RLS: comprador lê as próprias; criador lê as da sua área; **nenhuma**
      escrita pelo browser (tudo via Route Handler com admin).
- [ ] Leitura pública de `events` + `event_recordings` quando `for_sale = true`
      (só campos de vitrine: título, descrição, capa, duração, preço). Se a RLS
      ficar complicada, usar RPC `get_public_event_sale(p_creator_slug, p_event_slug)`.
- [ ] Pôr à venda exige "dados para receber" (mesma checagem de produto/Me pergunte).
- [ ] Estender o acesso da gravação: `has_recording_access(p_recording_id)` =
      `has_membership_access(...)` **ou** compra `paid` do `auth.uid()`.
      Usar na rota `media` (PR 4). A compra **não** dá acesso a canais/eventos.

## 2. Pagamento

- [ ] `POST api/recordings/[id]/checkout`: sessão obrigatória; recusa se já é
      membro com acesso ou já comprou; cria `recording_purchases` `pending`,
      cria a cobrança Pix com metadata `recordingPurchaseId` (ver como o
      "Me pergunte" cria a dele em `api/ask-me/*`).
- [ ] `lib/payments/recording-finalize.ts` → `finalizeRecordingPurchase(id)`:
      rechecar status no gateway, transição atômica `pending → paid`
      (`update ... where status = 'pending' returning`), notificar comprador e
      criador, `announceSale` se fizer sentido.
- [ ] Webhook `api/webhooks/abacatepay/route.ts`: `resolveRecordingPurchaseId`
      (metadata, depois `abacate_charge_id`), chamar o finalize.
- [ ] Rota de status para o polling do comprador (como `api/orders/[id]/status`).
- [ ] `api/dev/simulate-payment`: aceitar compra de gravação.
- [ ] `lib/payments/creator-withdraw.ts` (e `retry-failed-payments.ts`): incluir
      `recording_purchases` pagas no lote do criador e marcar `transfer_status`.
      Conferir a rota `api/creator/payout-balance` e o painel financeiro.
- [ ] Notificações: `recording_purchase_confirmed`, `recording_sale` (migration
      de tipos + `NotificationType`).

## 3. UI

- [ ] Painel (evento com gravação `ready`): toggle "Vender gravação" + preço.
      Só o preço, **sem** porcentagem nem "você recebe".
- [ ] `app/[creator]/eventos/[evento]/page.tsx` (pública, Server Component):
      capa, título, descrição, duração, preço, "Comprar gravação"; CTA "Seja
      membro e veja todas as gravações" → `/@slug/membros`. Membro com acesso vê
      "Assistir" direto. OG image como nas outras páginas do criador.
- [ ] Checkout: reaproveitar os componentes de Pix de `components/checkout` /
      `components/payments` (QR, copia e cola, aguardando com loop pequeno).
- [ ] "Minhas compras": hoje existe `/my-orders`. Adicionar seção "Gravações"
      nela (ou renomear a tela). Cada item abre o player.
- [ ] Página de assistir para comprador (sem layout da comunidade), ex.:
      `/my-orders/gravacoes/[id]`, protegida.

## 4. Pronto quando

- [ ] Não membro compra, o webhook libera (uma vez só, mesmo com webhook +
      polling simultâneos), ele assiste.
- [ ] O comprador **não** vê canais nem link do Meet (testar via API).
- [ ] A compra aparece no saldo do criador e no saque.
- [ ] Pix expirado não libera nada.
