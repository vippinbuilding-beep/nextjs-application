-- Canais da comunidade da área de membros (issue #25, entrega 2).
--
-- Cada área tem até 30 canais (D7). `post_policy` diz quem publica posts
-- novos: `creator_only` (ex.: #avisos; membros ainda respondem em thread) ou
-- `members`. `plan_ids` restringe o canal a alguns planos (nulo = todos).
-- Leitura via `private.has_membership_access`; escrita só pelo dono da área.
-- Toda área nasce com #avisos e #geral (trigger abaixo + backfill).

create table if not exists public.community_channels (
  id          uuid        primary key default gen_random_uuid(),
  area_id     uuid        not null references public.member_areas (id) on delete cascade,
  name        text        not null,
  description text,
  post_policy text        not null default 'members',
  plan_ids    uuid[],
  position    integer     not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (area_id, name)
);

create index if not exists community_channels_area_position_idx
  on public.community_channels (area_id, position, created_at);

alter table public.community_channels
  drop constraint if exists community_channels_name_format;
alter table public.community_channels
  add constraint community_channels_name_format
  check (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(name) <= 32);

alter table public.community_channels
  drop constraint if exists community_channels_description_len;
alter table public.community_channels
  add constraint community_channels_description_len
  check (description is null or char_length(description) <= 200);

alter table public.community_channels
  drop constraint if exists community_channels_post_policy_valid;
alter table public.community_channels
  add constraint community_channels_post_policy_valid
  check (post_policy in ('creator_only', 'members'));

alter table public.community_channels
  drop constraint if exists community_channels_position_non_negative;
alter table public.community_channels
  add constraint community_channels_position_non_negative
  check (position >= 0);

-- ── Regra de acesso para um usuário qualquer ───────────────────────────────
--
-- Igual a `private.has_membership_access`, mas para um usuário informado
-- (triggers de notificação e menção precisam checar o acesso de outra pessoa).

create schema if not exists private;

create or replace function private.user_has_membership_access(
  p_user_id uuid,
  p_area_id uuid,
  p_plan_ids uuid[] default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.member_areas a
    where a.id = p_area_id
      and a.creator_id = p_user_id
  )
  or exists (
    select 1
    from public.memberships m
    join public.member_areas a on a.id = m.area_id
    where m.area_id = p_area_id
      and m.user_id = p_user_id
      and m.status = 'ativa'
      and (m.active_until is null or m.active_until > now())
      and a.status = 'active'
      and (
        p_plan_ids is null
        or cardinality(p_plan_ids) = 0
        or m.plan_id = any (p_plan_ids)
      )
  );
$$;

revoke all on function private.user_has_membership_access(uuid, uuid, uuid[]) from public;

create or replace function private.is_member_area_owner(p_area_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.member_areas a
    where a.id = p_area_id
      and a.creator_id = (select auth.uid())
  );
$$;

revoke all on function private.is_member_area_owner(uuid) from public;
grant execute on function private.is_member_area_owner(uuid) to authenticated;

-- ── Consistência ───────────────────────────────────────────────────────────

create or replace function private.community_channels_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  channel_count integer;
begin
  if tg_op = 'UPDATE' then
    if new.area_id is distinct from old.area_id then
      raise exception 'O canal não pode mudar de área.';
    end if;
    new.updated_at := now();
  end if;

  new.name := lower(btrim(new.name));
  if new.description is not null then
    new.description := nullif(btrim(new.description), '');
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
    raise exception 'Os planos do canal precisam ser da mesma área.';
  end if;

  if tg_op = 'INSERT' then
    select count(*) into channel_count
    from public.community_channels
    where area_id = new.area_id;

    if channel_count >= 30 then
      raise exception 'Você pode ter no máximo 30 canais.'
        using errcode = 'check_violation',
              constraint = 'community_channels_limit';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists community_channels_before_write on public.community_channels;
create trigger community_channels_before_write
  before insert or update on public.community_channels
  for each row
  execute function private.community_channels_before_write();

-- Canais padrão de toda área nova.
create or replace function private.create_default_community_channels()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.community_channels (area_id, name, description, post_policy, position)
  values
    (new.id, 'avisos', 'Novidades e avisos do criador.', 'creator_only', 0),
    (new.id, 'geral', 'Conversa livre entre os membros.', 'members', 1)
  on conflict (area_id, name) do nothing;
  return new;
end;
$$;

revoke all on function private.create_default_community_channels() from public;

drop trigger if exists member_areas_default_channels on public.member_areas;
create trigger member_areas_default_channels
  after insert on public.member_areas
  for each row
  execute function private.create_default_community_channels();

-- Backfill das áreas criadas no PR 1.
insert into public.community_channels (area_id, name, description, post_policy, position)
select a.id, c.name, c.description, c.post_policy, c.position
from public.member_areas a
cross join (
  values
    ('avisos', 'Novidades e avisos do criador.', 'creator_only', 0),
    ('geral', 'Conversa livre entre os membros.', 'members', 1)
) as c(name, description, post_policy, position)
on conflict (area_id, name) do nothing;

-- Grants explícitos: projetos novos do Supabase não expõem tabelas à API
-- por padrão. A RLS continua decidindo quais linhas cada um vê.
grant select, insert, update, delete on public.community_channels to authenticated;
grant all on public.community_channels to service_role;

-- ── RLS ────────────────────────────────────────────────────────────────────

alter table public.community_channels enable row level security;

drop policy if exists "Community channels readable with access" on public.community_channels;
create policy "Community channels readable with access"
  on public.community_channels for select
  to authenticated
  using (private.has_membership_access(community_channels.area_id, community_channels.plan_ids));

drop policy if exists "Area owners insert channels" on public.community_channels;
create policy "Area owners insert channels"
  on public.community_channels for insert
  to authenticated
  with check (private.is_member_area_owner(community_channels.area_id));

drop policy if exists "Area owners update channels" on public.community_channels;
create policy "Area owners update channels"
  on public.community_channels for update
  to authenticated
  using (private.is_member_area_owner(community_channels.area_id))
  with check (private.is_member_area_owner(community_channels.area_id));

drop policy if exists "Area owners delete channels" on public.community_channels;
create policy "Area owners delete channels"
  on public.community_channels for delete
  to authenticated
  using (private.is_member_area_owner(community_channels.area_id));

notify pgrst, 'reload schema';
