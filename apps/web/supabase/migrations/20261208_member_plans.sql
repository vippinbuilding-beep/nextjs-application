-- Planos mensais da área de membros (issue #25, entrega 1).
--
-- Só cadastro e exibição: a cobrança recorrente vem depois do cartão de
-- crédito (D1). `price_cents` fica guardado para quando ela existir.
-- Plano não é apagado (memberships apontam para ele): o criador arquiva
-- (`is_active = false`) e ele some da página pública.
--
-- Limites (D7, provisórios): até 5 planos ativos por área, preço de
-- R$ 5,00 a R$ 1.000,00. Espelhados em `@vippin/core/domain/member-area`.

create table if not exists public.member_plans (
  id          uuid        primary key default gen_random_uuid(),
  area_id     uuid        not null references public.member_areas (id) on delete cascade,
  name        text        not null,
  price_cents integer     not null,
  benefits    text,
  sort_order  integer     not null default 0,
  is_active   boolean     not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists member_plans_area_sort_idx
  on public.member_plans (area_id, sort_order, created_at);

alter table public.member_plans
  drop constraint if exists member_plans_name_len;
alter table public.member_plans
  add constraint member_plans_name_len
  check (char_length(btrim(name)) between 2 and 60);

alter table public.member_plans
  drop constraint if exists member_plans_price_range;
alter table public.member_plans
  add constraint member_plans_price_range
  check (price_cents between 500 and 100000);

alter table public.member_plans
  drop constraint if exists member_plans_benefits_len;
alter table public.member_plans
  add constraint member_plans_benefits_len
  check (benefits is null or char_length(benefits) <= 2000);

alter table public.member_plans
  drop constraint if exists member_plans_sort_order_non_negative;
alter table public.member_plans
  add constraint member_plans_sort_order_non_negative
  check (sort_order >= 0);

create or replace function public.set_member_plans_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists member_plans_set_updated_at on public.member_plans;
create trigger member_plans_set_updated_at
  before update on public.member_plans
  for each row
  execute function public.set_member_plans_updated_at();

-- Limite de planos ativos por área (vale para insert e para reativar).
create or replace function public.enforce_member_plans_limit()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  active_count integer;
begin
  if not new.is_active then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.is_active then
    return new;
  end if;

  select count(*) into active_count
  from public.member_plans
  where area_id = new.area_id
    and is_active
    and id <> new.id;

  if active_count >= 5 then
    raise exception 'Você pode ter no máximo 5 planos ativos.'
      using errcode = 'check_violation',
            constraint = 'member_plans_active_limit';
  end if;

  return new;
end;
$$;

drop trigger if exists member_plans_enforce_limit on public.member_plans;
create trigger member_plans_enforce_limit
  before insert or update of is_active on public.member_plans
  for each row
  execute function public.enforce_member_plans_limit();

-- O plano não muda de área depois de criado.
create or replace function public.prevent_member_plan_area_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.area_id is distinct from old.area_id then
    raise exception 'O plano não pode mudar de área.';
  end if;
  return new;
end;
$$;

drop trigger if exists member_plans_prevent_area_change on public.member_plans;
create trigger member_plans_prevent_area_change
  before update of area_id on public.member_plans
  for each row
  execute function public.prevent_member_plan_area_change();

alter table public.member_plans enable row level security;

-- Público: planos ativos de áreas ativas. Dono: todos.
-- (A policy de memberships não lê member_plans, então não há recursão.)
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
  );

drop policy if exists "Creators insert own member plans" on public.member_plans;
create policy "Creators insert own member plans"
  on public.member_plans for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.member_areas a
      where a.id = member_plans.area_id
        and a.creator_id = (select auth.uid())
    )
  );

drop policy if exists "Creators update own member plans" on public.member_plans;
create policy "Creators update own member plans"
  on public.member_plans for update
  to authenticated
  using (
    exists (
      select 1
      from public.member_areas a
      where a.id = member_plans.area_id
        and a.creator_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.member_areas a
      where a.id = member_plans.area_id
        and a.creator_id = (select auth.uid())
    )
  );

notify pgrst, 'reload schema';
