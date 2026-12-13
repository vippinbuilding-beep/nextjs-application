-- Rodízio da conciliação diária (issue #25, PR 7).
--
-- O cron relê na AbacatePay as assinaturas perto do fim do período e as
-- recém-canceladas. Algumas ficam nesse estado por dias (renovação sem
-- cobrança registrada, novas tentativas), e ordenar só pela data faria o lote
-- repetir sempre as mesmas. `last_reconciled_at` registra a última releitura:
-- o lote vai das nunca lidas para as lidas há mais tempo.

alter table public.member_subscriptions
  add column if not exists last_reconciled_at timestamptz;

create index if not exists member_subscriptions_reconcile_idx
  on public.member_subscriptions (last_reconciled_at nulls first)
  where status in ('ativa', 'inadimplente', 'cancelada');
