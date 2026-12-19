-- Criar vídeo falhava com "new row violates row-level security policy".
-- O insert passava, mas devolver a linha nova (insert ... returning) passa pela
-- política de leitura, e a consulta de `has_recording_access` ainda não vê a
-- linha que acabou de entrar. O criador lê o próprio vídeo pela coluna da linha.
alter policy recording_read on public.recordings
  using (creator_id = (select auth.uid()) or private.has_recording_access(id));
