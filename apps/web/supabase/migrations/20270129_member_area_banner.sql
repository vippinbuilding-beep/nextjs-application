-- Banner da área (topo da coluna, estilo Discord), separado da capa da página
-- de venda: o criador troca só o banner. Mesmo bucket privado `member-areas`,
-- em `{userId}/{areaId}/banner-{arquivo}`, servido por
-- `/api/member-areas/[id]/banner`. Sem banner, a casca usa a capa.
alter table public.member_areas
  add column if not exists banner_path text,
  add column if not exists banner_mime text;

alter table public.member_areas
  drop constraint if exists member_areas_banner_path_owner;
alter table public.member_areas
  add constraint member_areas_banner_path_owner
  check (banner_path is null or (
    split_part(banner_path, '/', 1) = creator_id::text
    and split_part(banner_path, '/', 2) = id::text
    and split_part(banner_path, '/', 3) like 'banner-%'
  ));
