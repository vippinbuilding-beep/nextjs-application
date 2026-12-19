-- Logo da comunidade: aparece na barra das áreas (estilo Discord) no lugar das
-- iniciais. Mesmo bucket privado `member-areas`, em
-- `{userId}/{areaId}/logo-{arquivo}`, servida por `/api/member-areas/[id]/logo`.
alter table public.member_areas
  add column if not exists logo_path text,
  add column if not exists logo_mime text;

alter table public.member_areas
  drop constraint if exists member_areas_logo_path_owner;
alter table public.member_areas
  add constraint member_areas_logo_path_owner
  check (logo_path is null or (
    split_part(logo_path, '/', 1) = creator_id::text
    and split_part(logo_path, '/', 2) = id::text
    and split_part(logo_path, '/', 3) like 'logo-%'
  ));
