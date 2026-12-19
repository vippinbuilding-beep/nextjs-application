-- E-mails da agenda da área de membros.
--
-- Os avisos de evento nascem no banco (triggers e `pg_cron`), não no Node, então
-- não passam por `createNotification` nem pelo e-mail. Esta migration:
--
--   1. cria o aviso `event_rescheduled` (horário ou duração mudou), in-app;
--   2. guarda em cada notificação se o e-mail dela já foi decidido
--      (`email_checked_at`) e qual e-mail saiu (`email_outbox_id`);
--   3. deixa o membro desligar os e-mails da agenda de uma área
--      (`memberships.event_emails`, pelo link no rodapé do e-mail);
--   4. guarda cabeçalhos por e-mail na fila (`List-Unsubscribe`);
--   5. a cada 5 min, se há aviso de evento esperando, o `pg_net` chama
--      `POST {app_url}/api/cron/member-event-emails`. A rota decide o que vira
--      e-mail (regras contra spam em lib/member-events/event-email-plan.ts).
--
-- Configuração (uma vez, no SQL editor do projeto; sem isso o job não faz nada):
--
--   select vault.create_secret('https://vippin.com.br', 'app_url');
--   select vault.create_secret('<mesmo valor do MEMBER_AREA_CRON_SECRET da Vercel>', 'member_area_cron_secret');
--
-- O secret é só da área de membros (não é o CRON_SECRET dos outros crons).

-- ── 1. Tipo novo ────────────────────────────────────────────────────────────

-- Acrescenta ao CHECK atual em vez de copiar a lista (outras branches também
-- mexem nela). Rodar de novo não faz nada.
do $migration$
declare
  def text;
begin
  select pg_get_constraintdef(c.oid) into def
  from pg_constraint c
  where c.conname = 'notifications_type_valid'
    and c.conrelid = 'public.notifications'::regclass;

  if def is null then
    raise exception 'notifications_type_valid não existe';
  end if;
  if position('''event_rescheduled''' in def) > 0 then
    return;
  end if;
  if (char_length(def) - char_length(replace(def, 'ARRAY[', ''))) / char_length('ARRAY[') <> 1 then
    raise exception 'Formato inesperado de notifications_type_valid: %', def;
  end if;

  alter table public.notifications drop constraint notifications_type_valid;
  execute 'alter table public.notifications add constraint notifications_type_valid '
    || replace(def, 'ARRAY[', 'ARRAY[''event_rescheduled''::text, ');
end;
$migration$;

-- ── 2. Controle do e-mail por notificação ──────────────────────────────────

alter table public.notifications
  add column if not exists email_checked_at timestamptz,
  add column if not exists email_outbox_id uuid references public.email_outbox (id) on delete set null;

-- O que já existia não vira e-mail agora.
update public.notifications
set email_checked_at = now()
where email_checked_at is null
  and type in ('event_created', 'event_rescheduled', 'event_cancelled', 'event_reminder_24h', 'recording_published');

create index if not exists notifications_event_email_pending_idx
  on public.notifications (created_at)
  where email_checked_at is null
    and type in ('event_created', 'event_rescheduled', 'event_cancelled', 'event_reminder_24h', 'recording_published');

-- "Já recebeu e-mail deste evento há pouco?" (lembrete não repete o aviso).
create index if not exists notifications_event_emailed_idx
  on public.notifications (user_id, ((metadata ->> 'eventId')))
  where email_outbox_id is not null;

-- ── 3. Desligar os e-mails da agenda de uma área ───────────────────────────

alter table public.memberships
  add column if not exists event_emails boolean not null default true;

-- ── 4. Cabeçalhos na fila ──────────────────────────────────────────────────

alter table public.email_outbox
  add column if not exists headers jsonb;

-- ── 5. Aviso de remarcação ─────────────────────────────────────────────────

-- Mesma função de 20261218_event_notification_types.sql + o bloco de
-- remarcação. O e-mail espera 10 min sem edição (o criador costuma ajustar
-- várias vezes); o aviso in-app sai na hora.
create or replace function private.events_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  area_name text;
  meta jsonb;
begin
  select name into area_name from public.member_areas where id = new.area_id;
  meta := jsonb_build_object('areaId', new.area_id, 'eventId', new.id);

  if tg_op = 'INSERT' then
    if new.status = 'scheduled' and new.starts_at > now() then
      insert into public.notifications (user_id, type, title, body, href, metadata)
      select
        r.user_id,
        'event_created',
        'Novo evento em ' || area_name,
        new.title || ', dia ' || private.event_when(new.starts_at) || '.',
        private.event_href(new.area_id, new.slug),
        meta
      from private.event_recipients(new.area_id, new.plan_ids, false) as r;
    end if;
    return null;
  end if;

  if new.status = 'cancelled'
    and old.status <> 'cancelled'
    and new.starts_at + make_interval(mins => new.duration_minutes) > now() then
    insert into public.notifications (user_id, type, title, body, href, metadata)
    select
      r.user_id,
      'event_cancelled',
      'Evento cancelado: ' || new.title,
      'Estava marcado para o dia ' || private.event_when(new.starts_at) || '.',
      private.event_href(new.area_id, new.slug),
      meta
    -- Quem tinha acesso antes do cancelamento (planos antigos).
    from private.event_recipients(new.area_id, old.plan_ids, false) as r;
    return null;
  end if;

  -- Remarcado: ainda agendado, não acabou (no horário antigo nem no novo).
  if new.status = 'scheduled'
    and old.status = 'scheduled'
    and (new.starts_at is distinct from old.starts_at
      or new.duration_minutes is distinct from old.duration_minutes)
    and old.starts_at + make_interval(mins => old.duration_minutes) > now()
    and new.starts_at + make_interval(mins => new.duration_minutes) > now() then
    insert into public.notifications (user_id, type, title, body, href, metadata)
    select
      r.user_id,
      'event_rescheduled',
      'Evento remarcado: ' || new.title,
      case
        when new.starts_at is distinct from old.starts_at then
          'Agora é dia ' || private.event_when(new.starts_at)
            || ' (antes: ' || private.event_when(old.starts_at) || ').'
        else
          'Mudou a duração: agora são ' || new.duration_minutes || ' min.'
      end,
      private.event_href(new.area_id, new.slug),
      meta || jsonb_build_object(
        'oldStartsAt', old.starts_at,
        'oldDurationMinutes', old.duration_minutes
      )
    from private.event_recipients(new.area_id, new.plan_ids, false) as r;
  end if;

  return null;
end;
$$;

revoke all on function private.events_notify() from public;

drop trigger if exists events_notify on public.events;
create trigger events_notify
  after insert or update of status, starts_at, duration_minutes on public.events
  for each row
  execute function private.events_notify();

-- ── 6. Chamar o envio (pg_cron + pg_net) ───────────────────────────────────

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create or replace function private.kick_member_event_emails()
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  app_url text;
  secret text;
begin
  -- Nada esperando: não acorda a Vercel.
  if not exists (
    select 1
    from public.notifications
    where email_checked_at is null
      and type in ('event_created', 'event_rescheduled', 'event_cancelled', 'event_reminder_24h', 'recording_published')
      and created_at > now() - interval '2 days'
  ) then
    return null;
  end if;

  select decrypted_secret into app_url from vault.decrypted_secrets where name = 'app_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'member_area_cron_secret';
  if app_url is null or secret is null then
    return null;
  end if;

  return net.http_post(
    url := rtrim(app_url, '/') || '/api/cron/member-event-emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function private.kick_member_event_emails() from public;

select cron.schedule(
  'member-event-emails',
  '*/5 * * * *',
  $$select private.kick_member_event_emails();$$
);

notify pgrst, 'reload schema';
