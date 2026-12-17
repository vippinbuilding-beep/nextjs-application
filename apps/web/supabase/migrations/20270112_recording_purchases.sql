create table public.recording_purchases (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid not null references public.recordings,
  event_id uuid references public.events on delete set null,
  creator_id uuid not null references public.profiles,
  buyer_id uuid not null references public.profiles check (buyer_id<>creator_id),
  amount_cents integer not null check (amount_cents between 500 and 500000),
  platform_fee_cents integer not null check (platform_fee_cents>=0),
  creator_amount_cents integer not null check (creator_amount_cents>0),
  check (amount_cents=creator_amount_cents+platform_fee_cents),
  status text not null default 'pending' check (status in ('pending','paid','expired','refunded')),
  abacate_charge_id text unique,
  br_code text, br_code_base64 text, charge_expires_at timestamptz,
  superseded boolean not null default false,
  transfer_status text not null default 'pending' check (transfer_status in ('pending','held','sent','refunded','failed')),
  abacate_transfer_id text, transfer_error text,
  paid_at timestamptz check (status<>'paid' or paid_at is not null),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index recording_paid on public.recording_purchases(recording_id,buyer_id) where status='paid';
create unique index recording_pending on public.recording_purchases(recording_id,buyer_id) where status='pending';
create index recording_payout on public.recording_purchases(creator_id,transfer_status) where status='paid';
create trigger recording_purchase_timestamp before update on public.recording_purchases
  for each row execute function public.set_memberships_updated_at();
alter table public.recording_purchases enable row level security;
revoke all on public.recording_purchases from public,anon,authenticated;
grant select on public.recording_purchases to authenticated;
grant all on public.recording_purchases to service_role;
create policy purchases_read on public.recording_purchases for select to authenticated
  using (auth.uid() in (buyer_id,creator_id));

create or replace function private.has_recording_access(p_recording_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.recordings r where r.id=p_recording_id and
    (r.creator_id=auth.uid() or (r.published and (private.has_membership_access(r.area_id)
      or exists(select from public.recording_purchases p where p.recording_id=r.id
        and p.buyer_id=auth.uid() and p.status='paid')))));
$$;

create function public.get_my_recording_purchases()
returns table(purchase_id uuid,recording_id uuid,recording_slug text,title text,has_cover boolean,
  creator_name text,creator_slug text,paid_at timestamptz)
language sql stable security definer set search_path='' as $$
  select p.id,r.id,r.slug,r.title,r.cover_path is not null,coalesce(c.creator_name,c.slug),c.slug,p.paid_at
  from public.recording_purchases p join public.recordings r on r.id=p.recording_id
  join public.profiles c on c.id=p.creator_id
  where p.buyer_id=auth.uid() and p.status='paid' and r.published order by p.paid_at desc;
$$;
revoke all on function public.get_my_recording_purchases() from public,anon;
grant execute on function public.get_my_recording_purchases() to authenticated;
