-- Repasse das cobranças de assinatura (issue #25, plano 07d).
--
-- O saque do criador passa a somar as `membership_charges` pagas, liberadas
-- (`funds_available_at`, D+30 no cartão) e sem disputa em aberto. Como em
-- `orders` e `ask_me_questions`, cada cobrança guarda a transferência Pix
-- que a repassou e o erro da última tentativa.

alter table public.membership_charges
  add column if not exists abacate_transfer_id text,
  add column if not exists transfer_error text;

alter table public.membership_charges
  drop constraint if exists membership_charges_transfer_error_len;
alter table public.membership_charges
  add constraint membership_charges_transfer_error_len
  check (transfer_error is null or char_length(transfer_error) <= 2000);

-- Enviada ⇔ tem a transferência.
alter table public.membership_charges
  drop constraint if exists membership_charges_sent_has_transfer;
alter table public.membership_charges
  add constraint membership_charges_sent_has_transfer
  check (transfer_status <> 'sent' or abacate_transfer_id is not null);

-- Novas tentativas do repasse que falhou (cron), por idade.
create index if not exists membership_charges_failed_transfer_idx
  on public.membership_charges (updated_at)
  where status = 'paid' and transfer_status = 'failed';

-- O membro também lê as próprias cobranças (RLS): o repasse do criador
-- (transferência e erro) fica fora do que o browser pode ler.
revoke select on public.membership_charges from authenticated;
grant select (
  id, subscription_id, membership_id, area_id, creator_id, user_id,
  abacate_payment_id, payment_method, amount_cents, gateway_fee_cents,
  platform_fee_cents, creator_net_cents, period_start, period_end, status,
  paid_at, funds_available_at, dispute_status, transfer_status, refunded_at,
  created_at, updated_at
) on public.membership_charges to authenticated;
