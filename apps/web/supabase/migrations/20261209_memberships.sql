-- Quem é membro de qual área (issue #25, entrega 1).
--
-- Fonte da verdade do acesso: toda regra (RLS dos canais/posts, rota de vídeo,
-- link do Meet) lê desta tabela via `private.has_membership_access`.
--
-- Por enquanto só o criador adiciona/remove membros, à mão, pelo painel. A
-- escrita passa pelas Route Handlers em `/api/member-area/members` (precisam
-- achar o usuário por e-mail ou @, que o browser não pode ler), então não há
-- policy de insert/update/delete para o browser.
--
-- A cobrança recorrente (D1) vai preencher e renovar `active_until` depois.
-- `active_until` nulo = sem prazo (membro adicionado à mão).

create table if not exists public.memberships (
  id           uuid        primary key default gen_random_uuid(),
  area_id      uuid        not null references public.member_areas (id) on delete cascade,
  plan_id      uuid        not null references public.member_plans (id),
  user_id      uuid        not null references public.profiles (id) on delete cascade,
  status       text        not null default 'ativa',
  active_until timestamptz,
  source       text        not null default 'manual',
  added_by     uuid        references public.profiles (id) on delete set null,
  canceled_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (area_id, user_id)
);

create index if not exists memberships_user_id_idx on public.memberships (user_id);
create index if not exists memberships_plan_id_idx on public.memberships (plan_id);

alter table public.memberships
  drop constraint if exists memberships_status_valid;
alter table public.memberships
  add constraint memberships_status_valid
  check (status in ('ativa', 'cancelada', 'expirada'));

alter table public.memberships
  drop constraint if exists memberships_source_valid;
alter table public.memberships
  add constraint memberships_source_valid
  check (source in ('manual'));

alter table public.memberships
  drop constraint if exists memberships_canceled_at_matches_status;
alter table public.memberships
  add constraint memberships_canceled_at_matches_status
  check ((status = 'cancelada') = (canceled_at is not null));

create or replace function public.set_memberships_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists memberships_set_updated_at on public.memberships;
create trigger memberships_set_updated_at
  before update on public.memberships
  for each row
  execute function public.set_memberships_updated_at();

-- O plano precisa ser da mesma área, e o criador não vira membro da própria.
create or replace function public.enforce_membership_consistency()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  plan_area_id uuid;
  area_creator_id uuid;
begin
  select area_id into plan_area_id
  from public.member_plans
  where id = new.plan_id;

  if plan_area_id is distinct from new.area_id then
    raise exception 'O plano precisa ser da mesma área de membros.';
  end if;

  select creator_id into area_creator_id
  from public.member_areas
  where id = new.area_id;

  if area_creator_id = new.user_id then
    raise exception 'O criador já tem acesso à própria área.'
      using errcode = 'check_violation',
            constraint = 'memberships_not_owner';
  end if;

  return new;
end;
$$;

drop trigger if exists memberships_enforce_consistency on public.memberships;
create trigger memberships_enforce_consistency
  before insert or update of area_id, plan_id, user_id on public.memberships
  for each row
  execute function public.enforce_membership_consistency();

alter table public.memberships enable row level security;

-- Leitura: o próprio membro ou o dono da área. Sem escrita pelo browser.
drop policy if exists "Memberships readable by member or area owner" on public.memberships;
create policy "Memberships readable by member or area owner"
  on public.memberships for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1
      from public.member_areas a
      where a.id = memberships.area_id
        and a.creator_id = (select auth.uid())
    )
  );

-- O membro continua vendo o nome do próprio plano mesmo se ele for arquivado.
drop policy if exists "Member plans are readable" on public.member_plans;
create policy "Member plans are readable"
  on public.member_plans for select
  using (
    exists (
      select 1
      from public.member_areas a
      where a.id = member_plans.area_id
        and (
          a.creator_id = (select auth.uid())
          or (a.status = 'active' and member_plans.is_active)
        )
    )
    or exists (
      select 1
      from public.memberships m
      where m.plan_id = member_plans.id
        and m.user_id = (select auth.uid())
    )
  );

-- ── Regra de acesso (helper de RLS, fora do PostgREST) ──────────────────────
--
-- true se o usuário logado é o criador da área, ou tem membership `ativa`,
-- dentro do prazo, e (quando `p_plan_ids` não é nulo/vazio) num dos planos.
-- SECURITY DEFINER para as policies das próximas tabelas (canais, posts,
-- eventos) não reentrarem nas policies de memberships/member_areas.

create schema if not exists private;

create or replace function private.has_membership_access(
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
      and a.creator_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.memberships m
    join public.member_areas a on a.id = m.area_id
    where m.area_id = p_area_id
      and m.user_id = (select auth.uid())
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

revoke all on function private.has_membership_access(uuid, uuid[]) from public;
grant execute on function private.has_membership_access(uuid, uuid[]) to authenticated;

notify pgrst, 'reload schema';
