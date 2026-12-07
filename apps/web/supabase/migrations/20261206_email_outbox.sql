-- Fila de e-mails transacionais (Resend).
--
-- Cada e-mail nasce de uma notificação in-app (lib/notifications/dispatch.ts) e
-- entra aqui uma única vez por evento: `dedupe_key` é único, então webhooks e
-- crons que repetem não mandam e-mail duplicado. O envio é tentado na hora; o
-- que falhar fica `failed` e o cron diário tenta de novo (até 5 vezes, 3 dias).
--
-- O conteúdo já vai renderizado (subject/html/text) para que a nova tentativa
-- mande exatamente o mesmo payload (a Resend só deduplica pelo Idempotency-Key
-- quando o corpo é igual).
--
-- Só o servidor (service role) lê e escreve: RLS ligada e sem policies.

create table if not exists public.email_outbox (
  id                  uuid        primary key default gen_random_uuid(),
  dedupe_key          text        not null,
  user_id             uuid        references auth.users (id) on delete set null,
  notification_type   text        not null,
  to_email            text        not null,
  subject             text        not null,
  html                text        not null,
  text_body           text        not null,
  status              text        not null default 'pending',
  attempts            integer     not null default 0,
  provider_message_id text,
  last_error          text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  sent_at             timestamptz,

  constraint email_outbox_dedupe_key_unique unique (dedupe_key),
  constraint email_outbox_status_valid
    check (status in ('pending', 'sent', 'failed', 'skipped')),
  constraint email_outbox_dedupe_key_length
    check (char_length(dedupe_key) between 1 and 256),
  constraint email_outbox_subject_length
    check (char_length(subject) between 1 and 300),
  constraint email_outbox_to_email_format
    check (to_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint email_outbox_attempts_range
    check (attempts between 0 and 20),
  constraint email_outbox_sent_consistency
    check ((status = 'sent') = (sent_at is not null))
);

-- O cron só olha o que ainda falta mandar.
create index if not exists email_outbox_retry_idx
  on public.email_outbox (created_at)
  where status in ('pending', 'failed');

create index if not exists email_outbox_user_id_idx
  on public.email_outbox (user_id);

create or replace function public.set_email_outbox_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists email_outbox_set_updated_at on public.email_outbox;
create trigger email_outbox_set_updated_at
  before update on public.email_outbox
  for each row execute function public.set_email_outbox_updated_at();

alter table public.email_outbox enable row level security;

-- Sem policies: anon/authenticated não enxergam nada. Revoga também os grants
-- padrão do schema public por defesa em profundidade.
revoke all on public.email_outbox from anon, authenticated;
