-- Eventos ao vivo da área de membros (issue #25, entrega 3).
--
-- O criador agenda o evento (data, duração, capa, planos com acesso) e cola o
-- link do Google Meet. O link fica numa tabela à parte, `event_private_links`,
-- porque a RLS é por linha e não por coluna: a linha de `events` pode ficar
-- pública no futuro (venda avulsa da gravação, PR 5), o link nunca. Membros
-- não leem o link pela API: `GET /api/member-events/[id]/meet` confere acesso
-- e janela de horário (15 min antes até o fim + 1 h) e lê com a service role.
--
-- "Anteriores" sai do horário (`starts_at + duration`), não de um status:
-- `status` só diferencia agendado de cancelado. Não há delete pelo browser;
-- o criador cancela (os membros são avisados).

create table if not exists public.events (
  id                   uuid        primary key default gen_random_uuid(),
  area_id              uuid        not null references public.member_areas (id) on delete cascade,
  slug                 text        not null,
  title                text        not null,
  description          text,
  starts_at            timestamptz not null,
  duration_minutes     integer     not null default 60,
  cover_path           text,
  cover_mime           text,
  plan_ids             uuid[],
  status               text        not null default 'scheduled',
  cancelled_at         timestamptz,
  reminder_24h_sent_at timestamptz,
  reminder_15m_sent_at timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (area_id, slug)
);

create index if not exists events_area_starts_at_idx
  on public.events (area_id, starts_at);

-- Lembretes: só eventos agendados que ainda não começaram.
create index if not exists events_reminders_idx
  on public.events (starts_at)
  where status = 'scheduled';

alter table public.events
  drop constraint if exists events_slug_format;
alter table public.events
  add constraint events_slug_format
  check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80);

alter table public.events
  drop constraint if exists events_title_len;
alter table public.events
  add constraint events_title_len
  check (char_length(btrim(title)) between 1 and 120);

alter table public.events
  drop constraint if exists events_description_len;
alter table public.events
  add constraint events_description_len
  check (description is null or char_length(description) <= 5000);

alter table public.events
  drop constraint if exists events_duration_range;
alter table public.events
  add constraint events_duration_range
  check (duration_minutes between 15 and 600);

alter table public.events
  drop constraint if exists events_status_valid;
alter table public.events
  add constraint events_status_valid
  check (status in ('scheduled', 'cancelled'));

alter table public.events
  drop constraint if exists events_cancelled_at_matches_status;
alter table public.events
  add constraint events_cancelled_at_matches_status
  check ((status = 'cancelled') = (cancelled_at is not null));

-- ── Consistência ───────────────────────────────────────────────────────────

create schema if not exists private;

create or replace function private.events_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  area_creator_id uuid;
begin
  if tg_op = 'UPDATE' then
    if new.area_id is distinct from old.area_id then
      raise exception 'O evento não pode mudar de área.';
    end if;
    if old.status = 'cancelled' and new.status <> 'cancelled' then
      raise exception 'Evento cancelado não volta. Crie um novo.'
        using errcode = 'check_violation',
              constraint = 'events_cancelled_final';
    end if;
    -- Remarcou: os lembretes valem para o horário novo.
    if new.starts_at is distinct from old.starts_at then
      new.reminder_24h_sent_at := null;
      new.reminder_15m_sent_at := null;
    end if;
    new.updated_at := now();
  end if;

  new.title := btrim(new.title);
  if new.description is not null then
    new.description := nullif(btrim(new.description), '');
  end if;

  if new.status = 'cancelled' and new.cancelled_at is null then
    new.cancelled_at := now();
  elsif new.status <> 'cancelled' then
    new.cancelled_at := null;
  end if;

  -- Lista vazia = todos os planos.
  if new.plan_ids is not null and cardinality(new.plan_ids) = 0 then
    new.plan_ids := null;
  end if;

  if new.plan_ids is not null and exists (
    select 1
    from unnest(new.plan_ids) as p(id)
    where not exists (
      select 1
      from public.member_plans mp
      where mp.id = p.id
        and mp.area_id = new.area_id
    )
  ) then
    raise exception 'Os planos do evento precisam ser da mesma área.';
  end if;

  -- A capa fica na pasta do dono da área (bucket `member-areas`).
  if new.cover_path is not null then
    select creator_id into area_creator_id
    from public.member_areas
    where id = new.area_id;

    if split_part(new.cover_path, '/', 1) is distinct from area_creator_id::text then
      raise exception 'Capa fora da pasta do criador.'
        using errcode = 'check_violation',
              constraint = 'events_cover_path_owner';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists events_before_write on public.events;
create trigger events_before_write
  before insert or update on public.events
  for each row
  execute function private.events_before_write();

-- ── Permissões ─────────────────────────────────────────────────────────────
--
-- O browser escreve só as colunas do formulário. `reminder_*_sent_at` e
-- `cancelled_at` são do banco (cron e trigger).

revoke all on public.events from anon, authenticated;
grant select on public.events to authenticated;
grant insert (
  id, area_id, slug, title, description, starts_at, duration_minutes,
  cover_path, cover_mime, plan_ids
) on public.events to authenticated;
grant update (
  title, description, starts_at, duration_minutes,
  cover_path, cover_mime, plan_ids, status
) on public.events to authenticated;
grant all on public.events to service_role;

alter table public.events enable row level security;

drop policy if exists "Events readable with access" on public.events;
create policy "Events readable with access"
  on public.events for select
  to authenticated
  using (private.has_membership_access(events.area_id, events.plan_ids));

drop policy if exists "Area owners insert events" on public.events;
create policy "Area owners insert events"
  on public.events for insert
  to authenticated
  with check (
    private.is_member_area_owner(events.area_id)
    and status = 'scheduled'
  );

drop policy if exists "Area owners update events" on public.events;
create policy "Area owners update events"
  on public.events for update
  to authenticated
  using (private.is_member_area_owner(events.area_id))
  with check (private.is_member_area_owner(events.area_id));

-- ── Link do Meet (nunca sai direto para membros) ─────────────────────────────

create table if not exists public.event_private_links (
  event_id   uuid        primary key references public.events (id) on delete cascade,
  meet_url   text        not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.event_private_links
  drop constraint if exists event_private_links_meet_url_format;
alter table public.event_private_links
  add constraint event_private_links_meet_url_format
  check (
    meet_url ~ '^https://meet\.google\.com/[A-Za-z0-9/_?=&.-]+$'
    and char_length(meet_url) <= 300
  );

create or replace function private.event_private_links_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.meet_url := btrim(new.meet_url);
  if tg_op = 'UPDATE' then
    if new.event_id is distinct from old.event_id then
      raise exception 'O link não pode mudar de evento.';
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists event_private_links_before_write on public.event_private_links;
create trigger event_private_links_before_write
  before insert or update on public.event_private_links
  for each row
  execute function private.event_private_links_before_write();

create or replace function private.is_event_owner(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.events e
    join public.member_areas a on a.id = e.area_id
    where e.id = p_event_id
      and a.creator_id = (select auth.uid())
  );
$$;

revoke all on function private.is_event_owner(uuid) from public;
grant execute on function private.is_event_owner(uuid) to authenticated;

revoke all on public.event_private_links from anon, authenticated;
grant select, insert, update, delete on public.event_private_links to authenticated;
grant all on public.event_private_links to service_role;

alter table public.event_private_links enable row level security;

-- Só o dono. Membros recebem o link pela rota `/api/member-events/[id]/meet`.
drop policy if exists "Event owners read links" on public.event_private_links;
create policy "Event owners read links"
  on public.event_private_links for select
  to authenticated
  using (private.is_event_owner(event_private_links.event_id));

drop policy if exists "Event owners insert links" on public.event_private_links;
create policy "Event owners insert links"
  on public.event_private_links for insert
  to authenticated
  with check (private.is_event_owner(event_private_links.event_id));

drop policy if exists "Event owners update links" on public.event_private_links;
create policy "Event owners update links"
  on public.event_private_links for update
  to authenticated
  using (private.is_event_owner(event_private_links.event_id))
  with check (private.is_event_owner(event_private_links.event_id));

drop policy if exists "Event owners delete links" on public.event_private_links;
create policy "Event owners delete links"
  on public.event_private_links for delete
  to authenticated
  using (private.is_event_owner(event_private_links.event_id));

notify pgrst, 'reload schema';
