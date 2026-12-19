-- Existing hosted checkouts offered only card payments.
alter table public.member_subscriptions
  add column checkout_method text not null default 'card'
  check (checkout_method in ('card', 'pix'));
