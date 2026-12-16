-- Mais motivos de retenção do repasse (issue #25, PR 7).
--
-- Cobrança que não virou acesso (assinatura duplicada, checkout pago depois
-- de encerrado, valor diferente do contratado) também fica retida: o
-- reembolso é manual e o criador não pode sacar esse valor no D+30.

alter table public.membership_charges
  drop constraint if exists membership_charges_hold_reason_valid;
alter table public.membership_charges
  add constraint membership_charges_hold_reason_valid
  check (hold_reason is null or hold_reason in (
    'area_unpublished',
    'member_removed',
    'charged_after_cancel',
    'not_activated',
    'amount_mismatch'
  ));
