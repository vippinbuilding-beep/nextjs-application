-- Repasse pró-rata do plano anual (issue #25).
--
-- Antes, cada cobrança saía inteira no D+30: no anual, o ano todo ia para o
-- criador no primeiro mês, e um corte de acesso depois disso (remover o
-- membro, tirar a área do ar, reembolso) não tinha o que reter.
--
-- Agora o repasse de cada cobrança é dividido em parcelas:
--   - mensal: 1 parcela, liberada em `funds_available_at` (D+30), como antes;
--   - anual: 12 parcelas, a primeira em `funds_available_at` e as seguintes
--     mês a mês. Cada parcela só sai depois do mês que ela paga.
--
-- A cobrança segue sendo a trava (retida, estornada, contestada: nenhuma
-- parcela sai). A parcela guarda o Pix que a repassou: uma parcela com
-- transferência nunca é paga de novo. Quando todas saíram, a cobrança vira
-- `sent` com a última transferência.
--
-- As parcelas nascem por gatilho junto com a cobrança (mesma transação) e
-- acompanham mudanças de `funds_available_at` e `creator_net_cents`.

create table if not exists public.membership_charge_parcels (
  id                  uuid        primary key default gen_random_uuid(),
  charge_id           uuid        not null references public.membership_charges (id) on delete cascade,
  creator_id          uuid        not null references public.profiles (id) on delete cascade,
  seq                 smallint    not null,
  amount_cents        integer     not null,
  available_at        timestamptz not null,
  transfer_status     text        not null default 'pending',
  abacate_transfer_id text,
  transfer_error      text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint membership_charge_parcels_seq_valid check (seq between 1 and 12),
  constraint membership_charge_parcels_amount_valid check (amount_cents >= 0),
  constraint membership_charge_parcels_status_valid check (transfer_status in ('pending', 'failed', 'sent')),
  constraint membership_charge_parcels_sent_has_transfer check (transfer_status <> 'sent' or abacate_transfer_id is not null),
  constraint membership_charge_parcels_error_len check (transfer_error is null or char_length(transfer_error) <= 2000),
  constraint membership_charge_parcels_charge_seq_unique unique (charge_id, seq)
);

-- Saque: parcelas do criador ainda não repassadas, pela data de liberação.
create index if not exists membership_charge_parcels_payable_idx
  on public.membership_charge_parcels (creator_id, available_at)
  where transfer_status in ('pending', 'failed') and abacate_transfer_id is null;

-- Novas tentativas do repasse que falhou (cron), por idade.
create index if not exists membership_charge_parcels_failed_idx
  on public.membership_charge_parcels (updated_at)
  where transfer_status = 'failed';

-- Só o servidor (service role) lê e escreve.
revoke all on public.membership_charge_parcels from anon, authenticated;
grant all on public.membership_charge_parcels to service_role;
alter table public.membership_charge_parcels enable row level security;

drop trigger if exists membership_charge_parcels_set_updated_at on public.membership_charge_parcels;
create trigger membership_charge_parcels_set_updated_at
  before update on public.membership_charge_parcels
  for each row
  execute function public.set_membership_charges_updated_at();

-- Parte da parcela `seq` de `n`: divisão inteira, o resto na última.
create or replace function public.membership_charge_parcel_amount(p_net integer, p_count integer, p_seq integer)
returns integer
language sql
immutable
as $$
  select (p_net / p_count) + case when p_seq = p_count then p_net - (p_net / p_count) * p_count else 0 end;
$$;

-- Quantas parcelas: 12 no anual, 1 no resto.
create or replace function public.membership_charge_parcel_count(p_subscription_id uuid)
returns integer
language sql
stable
set search_path = public
as $$
  select case when s.interval = 'year' then 12 else 1 end
  from public.member_subscriptions s
  where s.id = p_subscription_id;
$$;

create or replace function public.create_membership_charge_parcels()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if exists (select 1 from public.membership_charge_parcels where charge_id = new.id) then
    return new;
  end if;
  -- Já repassada (ou com Pix registrado): uma parcela só, enviada.
  if new.abacate_transfer_id is not null then
    insert into public.membership_charge_parcels
      (charge_id, creator_id, seq, amount_cents, available_at, transfer_status, abacate_transfer_id)
    values
      (new.id, new.creator_id, 1, new.creator_net_cents, new.funds_available_at, 'sent', new.abacate_transfer_id);
    return new;
  end if;
  v_count := coalesce(public.membership_charge_parcel_count(new.subscription_id), 1);
  insert into public.membership_charge_parcels
    (charge_id, creator_id, seq, amount_cents, available_at, transfer_status, transfer_error)
  select
    new.id,
    new.creator_id,
    g.seq,
    public.membership_charge_parcel_amount(new.creator_net_cents, v_count, g.seq),
    new.funds_available_at + make_interval(months => g.seq - 1),
    case when new.transfer_status = 'failed' then 'failed' else 'pending' end,
    case when new.transfer_status = 'failed' then new.transfer_error else null end
  from generate_series(1, v_count) as g(seq);
  return new;
end;
$$;

revoke all on function public.create_membership_charge_parcels() from public, anon, authenticated;

drop trigger if exists membership_charges_create_parcels on public.membership_charges;
create trigger membership_charges_create_parcels
  after insert on public.membership_charges
  for each row
  execute function public.create_membership_charge_parcels();

-- Data de liberação ou valor mudou (correção da equipe): as parcelas que
-- ainda não saíram acompanham. O valor só é redividido se nenhuma saiu.
create or replace function public.sync_membership_charge_parcels()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if new.funds_available_at is distinct from old.funds_available_at then
    update public.membership_charge_parcels
       set available_at = new.funds_available_at + make_interval(months => seq - 1)
     where charge_id = new.id
       and transfer_status <> 'sent'
       and abacate_transfer_id is null;
  end if;
  if new.creator_net_cents is distinct from old.creator_net_cents
     and not exists (
       select 1 from public.membership_charge_parcels
        where charge_id = new.id and (transfer_status = 'sent' or abacate_transfer_id is not null)
     ) then
    select count(*) into v_count from public.membership_charge_parcels where charge_id = new.id;
    if v_count > 0 then
      update public.membership_charge_parcels
         set amount_cents = public.membership_charge_parcel_amount(new.creator_net_cents, v_count, seq)
       where charge_id = new.id;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_membership_charge_parcels() from public, anon, authenticated;

drop trigger if exists membership_charges_sync_parcels on public.membership_charges;
create trigger membership_charges_sync_parcels
  after update of funds_available_at, creator_net_cents on public.membership_charges
  for each row
  execute function public.sync_membership_charge_parcels();

-- Cobranças que já existiam: mesmas regras do gatilho.
insert into public.membership_charge_parcels
  (charge_id, creator_id, seq, amount_cents, available_at, transfer_status, abacate_transfer_id)
select c.id, c.creator_id, 1, c.creator_net_cents, c.funds_available_at, 'sent', c.abacate_transfer_id
from public.membership_charges c
where c.abacate_transfer_id is not null
  and not exists (select 1 from public.membership_charge_parcels p where p.charge_id = c.id);

insert into public.membership_charge_parcels
  (charge_id, creator_id, seq, amount_cents, available_at, transfer_status, transfer_error)
select
  c.id,
  c.creator_id,
  g.seq,
  public.membership_charge_parcel_amount(c.creator_net_cents, n.cnt, g.seq),
  c.funds_available_at + make_interval(months => g.seq - 1),
  case when c.transfer_status = 'failed' then 'failed' else 'pending' end,
  case when c.transfer_status = 'failed' then c.transfer_error else null end
from public.membership_charges c
cross join lateral (select coalesce(public.membership_charge_parcel_count(c.subscription_id), 1) as cnt) n
cross join lateral generate_series(1, n.cnt) as g(seq)
where c.abacate_transfer_id is null
  and not exists (select 1 from public.membership_charge_parcels p where p.charge_id = c.id);
