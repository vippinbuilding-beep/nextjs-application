insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('member-area-media', 'member-area-media', false, 209715200,
  array['image/jpeg','image/png','image/webp','video/mp4']);

create function private.can_upload_member_area_media(object_name text) returns boolean
language sql stable set search_path = '' as $$
  select (storage.foldername(object_name))[1] = auth.uid()::text and exists (
    select from public.member_area_media m
    where m.status = 'uploading' and (
      m.storage_path = object_name or
      (m.kind = 'video' and object_name in (
        replace(m.storage_path, '/media.mp4', '/poster.jpg'),
        replace(m.storage_path, '/media.mp4', '/poster.png'),
        replace(m.storage_path, '/media.mp4', '/poster.webp')
      ))
    )
  );
$$;

create policy member_area_media_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'member-area-media' and private.can_upload_member_area_media(name));

-- TUS upsert needs SELECT and UPDATE only while the reservation is open.
create policy member_area_media_resume on storage.objects for select to authenticated
  using (bucket_id = 'member-area-media' and private.can_upload_member_area_media(name));
create policy member_area_media_replace on storage.objects for update to authenticated
  using (bucket_id = 'member-area-media' and private.can_upload_member_area_media(name))
  with check (bucket_id = 'member-area-media' and private.can_upload_member_area_media(name));
