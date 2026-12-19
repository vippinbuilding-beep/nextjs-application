create table public.member_area_media (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references public.member_areas(id) on delete cascade,
  kind text not null check (kind in ('image', 'video')),
  storage_path text not null unique,
  poster_path text check (poster_path is null or (kind = 'video' and status = 'ready')),
  alt text not null default '' check (char_length(alt) <= 140),
  mime text not null,
  size_bytes bigint not null,
  sort_order integer not null default 0 check (sort_order >= 0),
  status text not null default 'uploading' check (status in ('uploading', 'ready')),
  created_at timestamptz not null default now(),
  check ((kind = 'image' and mime in ('image/jpeg','image/png','image/webp') and size_bytes between 1 and 10485760)
      or (kind = 'video' and mime = 'video/mp4' and size_bytes between 1 and 209715200))
);
create index member_area_media_order on public.member_area_media(area_id, sort_order);

create function private.validate_member_area_media() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  creator uuid;
  prefix text;
begin
  if tg_op = 'UPDATE' and (new.id <> old.id or new.area_id <> old.area_id) then
    raise check_violation using message = 'Item inválido.';
  end if;
  -- Serialize reservations, including unfinished uploads, on the parent row.
  if tg_op = 'INSERT' then
    select creator_id into strict creator from public.member_areas
      where id = new.area_id and (creator_id = auth.uid() or auth.role() = 'service_role') for update;
  else
    select creator_id into strict creator from public.member_areas where id = new.area_id;
  end if;
  prefix := creator || '/' || new.area_id || '/' || new.id || '/';
  if new.storage_path <> prefix || (case new.mime
      when 'image/jpeg' then 'media.jpg' when 'image/png' then 'media.png'
      when 'image/webp' then 'media.webp' else 'media.mp4' end)
    or new.poster_path not in (prefix || 'poster.jpg', prefix || 'poster.png', prefix || 'poster.webp') then
    raise check_violation using message = 'Caminho inválido.';
  end if;
  if tg_op = 'INSERT' then
    if (select count(*) from public.member_area_media where area_id = new.area_id) >= 10 then
      raise check_violation using message = 'A galeria aceita até 10 itens.';
    end if;
    select coalesce(max(sort_order), -1) + 1 into new.sort_order
      from public.member_area_media where area_id = new.area_id;
  end if;
  return new;
end;
$$;
create trigger validate_member_area_media before insert or update of id, area_id, storage_path, poster_path, mime
  on public.member_area_media for each row execute function private.validate_member_area_media();

alter table public.member_area_media enable row level security;
create policy media_owner on public.member_area_media for all to authenticated
  using (exists (select from public.member_areas a where a.id = area_id and a.creator_id = auth.uid()))
  with check (exists (select from public.member_areas a where a.id = area_id and a.creator_id = auth.uid()));
create policy media_public on public.member_area_media for select
  using (status = 'ready' and exists (select from public.member_areas a where a.id = area_id and a.status = 'active'));

-- Only the server can mark an upload ready after inspecting Storage.
revoke all on public.member_area_media from anon, authenticated;
grant select on public.member_area_media to anon, authenticated;
grant insert (id, area_id, kind, storage_path, mime, size_bytes), update (sort_order, alt), delete
  on public.member_area_media to authenticated;
grant all on public.member_area_media to service_role;

create function public.reorder_member_area_media(p_area_id uuid, p_ids uuid[]) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.member_areas where id = p_area_id and creator_id = auth.uid() for update;
  if not found or p_ids is null or cardinality(p_ids) > 10 then return false; end if;
  perform 1 from public.member_area_media where area_id = p_area_id for update;
  if (select array_agg(id order by id) from public.member_area_media where area_id = p_area_id and status = 'ready')
    is distinct from (select array_agg(id order by id) from unnest(p_ids) as items(id)) then
    return false;
  end if;
  update public.member_area_media m set sort_order = items.position - 1
    from unnest(p_ids) with ordinality as items(id, position)
    where m.area_id = p_area_id and m.id = items.id;
  return true;
end;
$$;
revoke all on function public.reorder_member_area_media(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_member_area_media(uuid, uuid[]) to authenticated;
