-- Área de membros do criador (issue #25, entrega 1).
--
-- Uma área por criador no MVP. Ela só fica visível para o público quando está
-- `active`; em `draft` só o dono vê. A capa vai para o bucket privado
-- `member-areas` em `{userId}/{areaId}/cover-{arquivo}` e é servida por
-- `/api/member-areas/[id]/cover` (como a capa do produto).
--
-- Não há delete pelo browser: apagar a área levaria junto os membros. Para
-- tirar do ar, o criador volta para `draft`.

create table if not exists public.member_areas (
  id          uuid        primary key default gen_random_uuid(),
  creator_id  uuid        not null unique references public.profiles (id) on delete cascade,
  name        text        not null,
  description text,
  rules       text,
  cover_path  text,
  cover_mime  text,
  status      text        not null default 'draft',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.member_areas
  drop constraint if exists member_areas_status_valid;
alter table public.member_areas
  add constraint member_areas_status_valid
  check (status in ('draft', 'active'));

alter table public.member_areas
  drop constraint if exists member_areas_name_len;
alter table public.member_areas
  add constraint member_areas_name_len
  check (char_length(btrim(name)) between 2 and 80);

alter table public.member_areas
  drop constraint if exists member_areas_description_len;
alter table public.member_areas
  add constraint member_areas_description_len
  check (description is null or char_length(description) <= 2000);

alter table public.member_areas
  drop constraint if exists member_areas_rules_len;
alter table public.member_areas
  add constraint member_areas_rules_len
  check (rules is null or char_length(rules) <= 4000);

-- A capa precisa estar na pasta do próprio criador.
alter table public.member_areas
  drop constraint if exists member_areas_cover_path_owner;
alter table public.member_areas
  add constraint member_areas_cover_path_owner
  check (cover_path is null or split_part(cover_path, '/', 1) = creator_id::text);

create or replace function public.set_member_areas_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists member_areas_set_updated_at on public.member_areas;
create trigger member_areas_set_updated_at
  before update on public.member_areas
  for each row
  execute function public.set_member_areas_updated_at();

alter table public.member_areas enable row level security;

drop policy if exists "Member areas are readable when active or by owner" on public.member_areas;
create policy "Member areas are readable when active or by owner"
  on public.member_areas for select
  using (
    status = 'active'
    or creator_id = (select auth.uid())
  );

drop policy if exists "Creators insert own member area" on public.member_areas;
create policy "Creators insert own member area"
  on public.member_areas for insert
  to authenticated
  with check (
    creator_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles
      where id = (select auth.uid())
        and role = 'creator'
    )
  );

drop policy if exists "Creators update own member area" on public.member_areas;
create policy "Creators update own member area"
  on public.member_areas for update
  to authenticated
  using (creator_id = (select auth.uid()))
  with check (creator_id = (select auth.uid()));

-- ── Storage: capa da área ────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'member-areas',
  'member-areas',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Bucket privado: sem leitura pública (a rota de capa usa a service role).
-- As escritas seguem o padrão por pasta `{auth.uid()}/...`.
drop policy if exists "Creators upload own member area files" on storage.objects;
create policy "Creators upload own member area files"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'member-areas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Creators update own member area files" on storage.objects;
create policy "Creators update own member area files"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'member-areas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'member-areas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Creators delete own member area files" on storage.objects;
create policy "Creators delete own member area files"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'member-areas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

notify pgrst, 'reload schema';
