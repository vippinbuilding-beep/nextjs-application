-- Limite de chamadas à AbacatePay por assinatura (issue #25, PR 7).
--
-- O portal do cliente cria uma sessão na AbacatePay a cada pedido; sem
-- limite, um usuário em loop gasta a chave da plataforma (que serve a todos
-- os pagamentos). `portal_requested_at` segura um pedido por vez a cada
-- alguns segundos. A consulta de status usa `last_reconciled_at` (20261231).

alter table public.member_subscriptions
  add column if not exists portal_requested_at timestamptz;
