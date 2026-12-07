-- Notificações dos eventos da área de membros (issue #25, entrega 3).
--
-- Tipos novos:
--   `event_created`         evento novo agendado (membros com acesso);
--   `event_cancelled`       evento cancelado antes de acabar;
--   `event_reminder_24h`    faltam até 24 h (não sai se o evento foi criado
--                           com menos de 24 h: o `event_created` já avisou);
--   `event_reminder_15m`    o link do Meet foi liberado (15 min antes);
--   `event_recording_ready` gravação publicada (usado no PR 4).
--
-- Os lembretes saem de `private.send_event_reminders()`, agendada no
-- `pg_cron` a cada 5 min (a Vercel do projeto só roda cron 1x/dia). Cada
-- lembrete marca `reminder_*_sent_at` no mesmo comando que cria as
-- notificações (`update ... where *_sent_at is null returning`), então rodar
-- duas vezes não duplica. O link do Meet nunca vai na notificação.
--
-- Inclui `platform_sale` (develop, `20261216_platform_sale_notification.sql`):
-- a lista do CHECK é sempre a completa.

alter table public.notifications
  drop constraint if exists notifications_type_valid;
alter table public.notifications
  add constraint notifications_type_valid
  check (type in (
    'ask_me_new_question',
    'ask_me_answered',
    'ask_me_refunded',
    'ask_me_payment_confirmed',
    'ask_me_deadline_soon',
    'ask_me_expired',
    'product_purchase_confirmed',
    'product_sale',
    'product_access_granted',
    'product_free_claim',
    'product_new_comment',
    'product_comment_reply',
    'profile_onboarding_complete',
    'profile_updated',
    'pix_transfer_sent',
    'pix_transfer_failed',
    'physical_order_paid',
    'physical_sale',
    'shipment_deadline_soon',
    'shipment_label_ready',
    'shipment_posted',
    'shipment_delivered',
    'shipment_problem',
    'order_released',
    'order_refunded',
    'order_return_requested',
    'platform_sale',
    'community_mention',
    'community_reply',
    'community_announcement',
    'event_created',
    'event_cancelled',
    'event_reminder_24h',
    'event_reminder_15m',
    'event_recording_ready'
  ));

-- ── Quem recebe ────────────────────────────────────────────────────────────

-- Membros com acesso ao evento agora (área publicada, membership ativa no
-- prazo e, se o evento é restrito, num dos planos). O dono entra só quando
-- `p_include_owner` (lembretes: ele também precisa entrar na chamada).
create or replace function private.event_recipients(
  p_area_id uuid,
  p_plan_ids uuid[],
  p_include_owner boolean
)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select m.user_id
  from public.memberships m
  join public.member_areas a on a.id = m.area_id
  where m.area_id = p_area_id
    and a.status = 'active'
    and m.status = 'ativa'
    and (m.active_until is null or m.active_until > now())
    and (
      p_plan_ids is null
      or cardinality(p_plan_ids) = 0
      or m.plan_id = any (p_plan_ids)
    )
  union
  select a.creator_id
  from public.member_areas a
  where a.id = p_area_id
    and p_include_owner;
$$;

revoke all on function private.event_recipients(uuid, uuid[], boolean) from public;

create or replace function private.event_href(p_area_id uuid, p_slug text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select '/@' || p.slug || '/membros/agenda/' || p_slug
      from public.member_areas a
      join public.profiles p on p.id = a.creator_id
      where a.id = p_area_id
        and p.slug is not null
    ),
    '/my-memberships'
  );
$$;

revoke all on function private.event_href(uuid, text) from public;

-- "12/12 às 19:00" no horário de Brasília.
create or replace function private.event_when(p_starts_at timestamptz)
returns text
language sql
stable
set search_path = public
as $$
  select to_char(p_starts_at at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI');
$$;

revoke all on function private.event_when(timestamptz) from public;

-- ── Criado e cancelado (triggers) ───────────────────────────────────────────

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
  end if;

  return null;
end;
$$;

revoke all on function private.events_notify() from public;

drop trigger if exists events_notify on public.events;
create trigger events_notify
  after insert or update of status on public.events
  for each row
  execute function private.events_notify();

-- Evento criado (ou remarcado) para dentro das próximas 24 h: o lembrete de
-- 24 h não sai (o aviso de evento novo já cobre). Triggers `before` rodam em
-- ordem alfabética, então este vem depois de `events_before_write`, que zera
-- os lembretes quando o horário muda.
create or replace function private.events_skip_reminder_24h()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.reminder_24h_sent_at is null
    and new.starts_at <= now() + interval '24 hours'
    and (tg_op = 'INSERT' or new.starts_at is distinct from old.starts_at) then
    new.reminder_24h_sent_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists events_skip_reminder_24h on public.events;
create trigger events_skip_reminder_24h
  before insert or update of starts_at on public.events
  for each row
  execute function private.events_skip_reminder_24h();

-- ── Lembretes (pg_cron) ────────────────────────────────────────────────────

create or replace function private.send_event_reminders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  sent_24h integer;
  sent_15m integer;
begin
  -- 24 h: começa em até 24 h e ainda falta mais de 1 h.
  with due as (
    update public.events e
    set reminder_24h_sent_at = now()
    from public.member_areas a
    where a.id = e.area_id
      and a.status = 'active'
      and e.status = 'scheduled'
      and e.reminder_24h_sent_at is null
      and e.starts_at > now() + interval '1 hour'
      and e.starts_at <= now() + interval '24 hours'
    returning e.id, e.area_id, e.slug, e.title, e.starts_at, e.plan_ids, a.name as area_name
  ),
  inserted as (
    insert into public.notifications (user_id, type, title, body, href, metadata)
    select
      r.user_id,
      'event_reminder_24h',
      'Lembrete: ' || d.title,
      'Dia ' || private.event_when(d.starts_at) || ', em ' || d.area_name || '.',
      private.event_href(d.area_id, d.slug),
      jsonb_build_object('areaId', d.area_id, 'eventId', d.id)
    from due d
    cross join lateral private.event_recipients(d.area_id, d.plan_ids, false) as r
    returning 1
  )
  select count(*) into sent_24h from inserted;

  -- 15 min: o link acabou de ser liberado (até 10 min depois do início, para
  -- uma rodada atrasada do cron não perder o aviso).
  with due as (
    update public.events e
    set reminder_15m_sent_at = now()
    from public.member_areas a
    where a.id = e.area_id
      and a.status = 'active'
      and e.status = 'scheduled'
      and e.reminder_15m_sent_at is null
      and e.starts_at <= now() + interval '15 minutes'
      and e.starts_at > now() - interval '10 minutes'
    returning e.id, e.area_id, e.slug, e.title, e.starts_at, e.plan_ids, a.name as area_name
  ),
  inserted as (
    insert into public.notifications (user_id, type, title, body, href, metadata)
    select
      r.user_id,
      'event_reminder_15m',
      'Já vai começar: ' || d.title,
      'O link da chamada está liberado. Começa às '
        || to_char(d.starts_at at time zone 'America/Sao_Paulo', 'HH24:MI') || '.',
      private.event_href(d.area_id, d.slug),
      jsonb_build_object('areaId', d.area_id, 'eventId', d.id)
    from due d
    cross join lateral private.event_recipients(d.area_id, d.plan_ids, true) as r
    returning 1
  )
  select count(*) into sent_15m from inserted;

  return sent_24h + sent_15m;
end;
$$;

revoke all on function private.send_event_reminders() from public;

-- A cada 5 min. `cron.schedule` com o mesmo nome substitui o agendamento.
create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule(
  'event-reminders',
  '*/5 * * * *',
  $$select private.send_event_reminders();$$
);

notify pgrst, 'reload schema';
