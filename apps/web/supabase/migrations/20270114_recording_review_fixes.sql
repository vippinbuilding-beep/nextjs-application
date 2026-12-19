-- Correções da revisão do PR #48 (gravações).

-- Disputa aberta numa compra de gravação: corta o acesso (que exige `paid`)
-- e segura o repasse até a disputa acabar. Estorno e disputa perdida usam
-- `refunded`.
alter table public.recording_purchases drop constraint recording_purchases_status_check;
alter table public.recording_purchases add constraint recording_purchases_status_check
  check (status in ('pending','paid','expired','refunded','disputed'));

-- O uploader manda `x-upsert: true` (retomar e trocar o vídeo), e upload com
-- upsert no Storage exige SELECT além de INSERT/UPDATE em `storage.objects`.
create policy recording_upload_read on storage.objects for select to authenticated
  using (bucket_id='recordings' and private.can_upload_recording(name));
