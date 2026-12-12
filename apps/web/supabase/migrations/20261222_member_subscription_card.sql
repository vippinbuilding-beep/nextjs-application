-- Cartão da assinatura, só para exibir em "Minhas áreas" (issue #25, PR 7b).
--
-- Vem do `payerInformation.CARD` dos webhooks `subscription.*` (bandeira e
-- últimos 4 dígitos; o cartão em si fica na AbacatePay). O browser lê pelas
-- colunas liberadas em `20261220_member_subscriptions.sql`, então as novas
-- precisam de grant explícito.

alter table public.member_subscriptions
  add column if not exists card_brand text,
  add column if not exists card_last_four text;

alter table public.member_subscriptions
  drop constraint if exists member_subscriptions_card_last_four_valid;
alter table public.member_subscriptions
  add constraint member_subscriptions_card_last_four_valid
  check (card_last_four is null or card_last_four ~ '^\d{4}$');

alter table public.member_subscriptions
  drop constraint if exists member_subscriptions_card_brand_len;
alter table public.member_subscriptions
  add constraint member_subscriptions_card_brand_len
  check (card_brand is null or char_length(card_brand) <= 30);

grant select (card_brand, card_last_four) on public.member_subscriptions to authenticated;

notify pgrst, 'reload schema';
