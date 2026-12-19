-- Motivo da retenção do repasse (issue #25, PR 7).
--
-- O repasse de uma cobrança fica retido (`transfer_status = 'held'`) por
-- disputa ou porque o criador cortou um acesso já pago. Com o motivo
-- gravado, uma retenção por "área fora do ar" é desfeita quando a área volta
-- (o acesso volta junto), sem soltar as de disputa ou de membro removido.

alter table public.membership_charges
  add column if not exists hold_reason text;

alter table public.membership_charges
  drop constraint if exists membership_charges_hold_reason_valid;
alter table public.membership_charges
  add constraint membership_charges_hold_reason_valid
  check (hold_reason is null or hold_reason in ('area_unpublished', 'member_removed', 'charged_after_cancel'));
