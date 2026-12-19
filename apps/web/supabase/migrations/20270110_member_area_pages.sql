-- Páginas extras de uma área de membros, ligadas pelo admin.
--
-- Por enquanto só `jobs` (vagas de edição de vídeo, docs/vagas-edicao). É uma
-- tabela à parte, e não uma coluna em `member_areas`, porque o dono pode
-- editar a própria área pela RLS e esta chave só pode mudar pelo admin: aqui
-- não há policy de escrita, só a service role (apps/dashboard) grava.

create table if not exists public.member_area_pages (
  area_id    uuid        not null references public.member_areas (id) on delete cascade,
  page       text        not null,
  enabled_by uuid        references auth.users (id) on delete set null,
  enabled_at timestamptz not null default now(),
  primary key (area_id, page)
);

alter table public.member_area_pages
  drop constraint if exists member_area_pages_page_valid;
alter table public.member_area_pages
  add constraint member_area_pages_page_valid
  check (page in ('jobs'));

create index if not exists member_area_pages_page_idx
  on public.member_area_pages (page, area_id);

alter table public.member_area_pages enable row level security;

-- Quem lê a área (publicada, ou o dono) vê quais páginas ela tem: a
-- apresentação pública mostra que a área inclui as vagas. A subconsulta passa
-- pela RLS de `member_areas`.
drop policy if exists "Member area pages are readable with the area" on public.member_area_pages;
create policy "Member area pages are readable with the area"
  on public.member_area_pages for select
  using (
    exists (
      select 1
      from public.member_areas a
      where a.id = member_area_pages.area_id
    )
  );

grant select on public.member_area_pages to anon, authenticated;
grant all on public.member_area_pages to service_role;

-- ── Acesso às vagas ────────────────────────────────────────────────────────
-- Verdadeiro se quem chama tem acesso (membro ativo ou dono) a alguma área com
-- a página de vagas ligada. As vagas são as mesmas para todas as áreas, então
-- basta uma.

create or replace function private.has_jobs_board_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.member_area_pages p
    where p.page = 'jobs'
      and private.has_membership_access(p.area_id)
  );
$$;

revoke all on function private.has_jobs_board_access() from public;
grant execute on function private.has_jobs_board_access() to authenticated;

notify pgrst, 'reload schema';
