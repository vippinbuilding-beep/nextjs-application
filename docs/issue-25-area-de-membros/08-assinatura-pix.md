# 08. Pix Automático na assinatura da área de membros

**Objetivo:** além do cartão, o fã pode assinar (mensal ou anual) com **Pix
Automático**: autoriza uma vez no app do banco, paga o primeiro ciclo na hora,
e os próximos são debitados sozinhos.

É o **mesmo fluxo do [07](07-assinatura-cartao.md)** (assinatura nativa da
AbacatePay, checkout hospedado, webhooks `subscription.*`, as mesmas tabelas e
telas). Este PR só soma o que é próprio do Pix.

Bloqueado pela **liberação do Pix Automático** na conta (pedido ao suporte,
ajuda@abacatepay.com). Sem ela, a API responde "PIX Automático is not
available for this store". Em modo de teste funciona depois de liberado.

## O que a doc diz (pages/cobrar/pix-automatico, lida em 12/12/2026)

- `methods: ["PIX"]` (ou `["CARD", "PIX"]`, o pagador escolhe no checkout).
- O QR da autorização vale 1 hora; o 1º ciclo é pago no mesmo passo.
- Os ciclos seguintes são debitados pelo banco, **sem QR novo**. O valor fica
  fixo na autorização.
- Sem trial, sem cupom, sem `retryPolicy` (quem tenta de novo é o banco);
  `change-plan` só para o mesmo valor.
- Recusa do banco: `subscription.payment_failed` com `rejectCode` (no lugar
  de `retryNumber`); **não** cancela.
- O pagador pode cancelar a autorização no app do banco:
  `subscription.cancelled` com `pix_automatic_authorization_refused`.
- Cancelar pela API também cancela a autorização no banco.

## Testado na sandbox (12/12/2026)

- O checkout com `methods: ["PIX"]` mostra "Pagar com Pix" → QR → "Simular
  pagamento"; a assinatura nasce com `method: "PIX"` e o pagamento
  `pix_char_...` (`status: "PAID"`, `platformFee: 80`).
- `nextChargeAt` fica 3 dias antes do `currentPeriodEnd`: o acesso segue o
  `currentPeriodEnd`.
- `checkout.completed` pode chegar antes do `subscription.completed`.
- Na sandbox funcionou sem pedir liberação; em produção, confirmar.

## O que muda no código

- [ ] `subscribe`: `methods: ["CARD", "PIX"]` quando a flag
      `PIX_AUTOMATIC_ENABLED` estiver ligada. A API aceita `retryPolicy` junto
      com `PIX` (testado), mas a doc diz que no Pix Automático quem tenta de
      novo é o banco: mandar mesmo assim (vale para o cartão no mesmo
      checkout).
- [ ] Sync: `payment_failed` com `rejectCode` → mesmo tratamento do cartão
      (`inadimplente`, aviso), mas o texto não fala em "trocar cartão": "O
      banco recusou o débito. Confira a autorização no app do banco."
- [ ] Sync: `cancelled` com `pix_automatic_authorization_refused` → igual a
      cancelamento pelo membro (acesso até `active_until`).
- [ ] `membership_charges`: guardar `payment_method` (`card` | `pix`), lido do
      `data.payment` / `payerInformation.method`; no Pix o
      `funds_available_at` é `paid_at + 7 dias` (só o arrependimento, sem D+30).
- [ ] Repasse: a regra do 07 passa a usar `funds_available_at` por método.
- [ ] Reembolso de Pix pelo portal: mesmo caminho do cartão.
- [ ] Telas: "Cartão ou Pix Automático" na página de membros; em
      `/my-memberships`, "Pix Automático" no lugar do cartão e sem "trocar
      cartão" no portal.
- [ ] D15 do 07 (quem já assina mantém o preço) vale em dobro aqui: o valor
      do Pix Automático não muda sem nova autorização.

## Pronto quando

- [ ] Modo de teste: assina com Pix Automático, o webhook cria a membership.
- [ ] Débito recusado simulado deixa "Em atraso" e o texto certo.
- [ ] Autorização cancelada no banco (simulada) mantém o acesso até o fim do
      período e não cobra mais.
- [ ] Cobrança Pix entra no saldo do criador em 7 dias, a do cartão em 30.
