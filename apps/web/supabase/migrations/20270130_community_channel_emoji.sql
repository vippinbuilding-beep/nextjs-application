-- Emoji opcional antes do nome do canal (estilo Discord). O nome continua
-- sendo o endereço do canal; o emoji é só visual. Um emoji (até 16 unidades,
-- para caber tom de pele e sequências como 👨‍💻), sem letra, número ou espaço.
alter table public.community_channels
  add column if not exists emoji text;
alter table public.community_channels
  drop constraint if exists community_channels_emoji_check;
alter table public.community_channels
  add constraint community_channels_emoji_check
  check (emoji is null or (char_length(emoji) between 1 and 16 and emoji !~ '[[:alnum:][:space:]]'));
