alter table public.products drop constraint products_slug_not_reserved;
alter table public.products add constraint products_slug_not_reserved
  check (slug not in ('membros','eventos','gravacoes')) not valid;

create table public.recordings (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references public.member_areas on delete cascade,
  creator_id uuid not null default auth.uid() references public.profiles,
  event_id uuid unique references public.events on delete set null,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug)<=80),
  unique(area_id,slug),
  title text not null check (title ~ '[^[:space:]]' and length(title)<=120),
  description text check (length(description)<=5000),
  cover_path text check (cover_path ~ ('^'||creator_id||'/'||id||'/cover-[a-f0-9-]+[.](png|jpg|webp)$')),
  storage_path text check (storage_path=creator_id||'/'||id||'/video.mp4'),
  size_bytes bigint check (size_bytes between 1 and 2147483648),
  duration_seconds integer check (duration_seconds>=0),
  status text not null default 'uploading' check (status in ('uploading','ready','failed')),
  published boolean not null default false check (not published or status='ready'),
  published_at timestamptz,
  for_sale boolean not null default false,
  price_cents integer,
  check (not for_sale or (price_cents is not null and price_cents between 500 and 500000)),
  rating_average numeric, rating_count integer not null default 0,
  comment_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function private.validate_recording() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public.member_areas where id=new.area_id and creator_id=new.creator_id)
    or (new.event_id is not null and not exists(select from public.events where id=new.event_id and area_id=new.area_id))
  then raise check_violation using message='Área ou evento inválido.'; end if;
  if new.for_sale and not exists(select from public.profiles where id=new.creator_id and nullif(trim(pix_key),'') is not null)
  then raise check_violation using message='Cadastre uma chave Pix antes de vender.'; end if;
  return new;
end $$;
create trigger validate_recording before insert or update of area_id,creator_id,event_id,for_sale,price_cents
on public.recordings for each row execute function private.validate_recording();
create trigger recordings_timestamp before update on public.recordings
for each row execute function public.set_memberships_updated_at();

create function private.has_recording_access(p_recording_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.recordings r where r.id=p_recording_id and
    (r.creator_id=auth.uid() or (r.published and private.has_membership_access(r.area_id))));
$$;
revoke all on function private.has_recording_access(uuid) from public,anon;
grant execute on function private.has_recording_access(uuid) to authenticated;

alter table public.recordings enable row level security;
revoke all on public.recordings from public,anon,authenticated;
grant all on public.recordings to service_role;
grant select, insert(area_id,title,description,event_id,slug),
  update(title,description,event_id,for_sale,price_cents) on public.recordings to authenticated;
create policy recording_read on public.recordings for select to authenticated
  using (private.has_recording_access(id));
create policy recording_create on public.recordings for insert to authenticated with check (creator_id=auth.uid());
create policy recording_edit on public.recordings for update to authenticated using (creator_id=auth.uid());

create function public.claim_recording_slug(p_area_id uuid,p_title text) returns text
language plpgsql set search_path='' as $$
declare
  base text := trim(both '-' from left(regexp_replace(lower(normalize(p_title,NFD)), '[^a-z0-9]+','-','g'),70));
  candidate text;
  suffix integer := 1;
begin
  if not exists(select from public.member_areas where id=p_area_id and creator_id=auth.uid())
    then raise insufficient_privilege; end if;
  if base='' then base:='gravacao'; end if;
  candidate:=base;
  while exists(select from public.recordings where area_id=p_area_id and slug=candidate) loop
    suffix:=suffix+1;
    candidate:=base||'-'||suffix;
  end loop;
  return candidate;
end $$;
revoke all on function public.claim_recording_slug(uuid,text) from public,anon;
grant execute on function public.claim_recording_slug(uuid,text) to authenticated;

create function public.get_public_recording(p_creator_slug text,p_recording_slug text)
returns table(id uuid,slug text,title text,description text,has_cover boolean,duration_seconds integer,
  for_sale boolean,price_cents integer,rating_average numeric,rating_count integer,
  creator_id uuid,creator_name text,creator_slug text)
language sql stable security definer set search_path='' as $$
  select r.id,r.slug,r.title,r.description,r.cover_path is not null,r.duration_seconds,
    r.for_sale,r.price_cents,r.rating_average,r.rating_count,p.id,coalesce(p.creator_name,p.slug),p.slug
  from public.recordings r join public.profiles p on p.id=r.creator_id
  where p.slug=p_creator_slug and r.slug=p_recording_slug and r.published and r.status='ready';
$$;
grant execute on function public.get_public_recording(text,text) to anon,authenticated;

-- Signed cover uploads share this bucket. Browser TUS writes are video-only.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('recordings','recordings',false,2147483648,array['video/mp4','image/jpeg','image/png','image/webp']);

create function private.can_upload_recording(object_name text) returns boolean
language sql stable set search_path='' as $$
  select exists(select from public.recordings r where r.creator_id=auth.uid()
    and r.status='uploading' and r.storage_path=object_name);
$$;
create policy recording_upload on storage.objects for insert to authenticated
  with check (bucket_id='recordings' and private.can_upload_recording(name));
create policy recording_replace on storage.objects for update to authenticated
  using (bucket_id='recordings' and private.can_upload_recording(name))
  with check (bucket_id='recordings' and private.can_upload_recording(name));
