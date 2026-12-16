-- Dias já pagos que passam para a assinatura nova (issue #25, PR 7).
--
-- Quem cancela segue com acesso até o fim do período pago e pode assinar de
-- novo (voltar atrás ou trocar mensal/anual). Os dias que ainda faltavam são
-- somados ao acesso da assinatura nova e guardados aqui, para valerem também
-- nas renovações, na falha de cobrança e no cancelamento dela (senão o acesso
-- cairia para o fim do período novo e os dias pagos se perderiam).

alter table public.member_subscriptions
  add column if not exists carried_over_seconds integer not null default 0;

alter table public.member_subscriptions
  drop constraint if exists member_subscriptions_carried_over_valid;
alter table public.member_subscriptions
  add constraint member_subscriptions_carried_over_valid
  check (carried_over_seconds >= 0);
