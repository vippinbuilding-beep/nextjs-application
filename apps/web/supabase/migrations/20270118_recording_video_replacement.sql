-- Trocar o vídeo sem despublicar. O vídeo novo sobe em `pending_storage_path`
-- (`video-{id}.mp4`) enquanto o atual segue no ar para membros e
-- compradores; a rota `complete` confere o arquivo e troca os dois caminhos.
-- Pode rodar mais de uma vez (ex.: colada no SQL Editor do banco de teste).

alter table public.recordings drop constraint if exists recordings_storage_path_check;

alter table public.recordings add constraint recordings_storage_path_check
  check (storage_path ~ ('^'||creator_id||'/'||id||'/video(-[a-f0-9-]+)?[.]mp4$'));

alter table public.recordings add column if not exists pending_storage_path text
  check (pending_storage_path ~ ('^'||creator_id||'/'||id||'/video-[a-f0-9-]+[.]mp4$'));

-- O dono sobe pelo navegador no primeiro envio (`uploading`) e na troca
-- (arquivo pendente de uma gravação pronta).
create or replace function private.can_upload_recording(object_name text) returns boolean
language sql stable set search_path='' as $$
  select exists(select from public.recordings r where r.creator_id=auth.uid()
    and ((r.status='uploading' and r.storage_path=object_name)
      or (r.status='ready' and r.pending_storage_path=object_name)));
$$;

notify pgrst, 'reload schema';
