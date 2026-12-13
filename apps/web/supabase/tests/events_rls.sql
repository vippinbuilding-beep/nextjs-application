-- Testes de RLS e notificações dos eventos (issue #25, entrega 3).
--
-- Como rodar: cole no SQL Editor do Supabase (ou `psql` como postgres) num
-- projeto com as migrations aplicadas. Tudo roda numa transação e termina em
-- ROLLBACK. Se alguma regra falhar, o `assert` aborta com a mensagem do caso.
--
-- Personagens: criador, membro A (plano A), membro B (plano B), removido e
-- estranho. Eventos: "aberto" (todos, começa em 10 min), "vip" (só plano B,
-- amanhã) e "longe" (todos, em 3 dias).
--
-- A janela do link (15 min antes) é checada na rota
-- `/api/member-events/[id]/meet` (TypeScript); aqui fica a garantia do banco:
-- membro nunca lê `event_private_links`.

begin;

-- Mesmo ajuste do community_rls.sql: permissões antigas só nesta transação.
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
-- ...mas `events` tem grants por coluna: refaz o que a migration deixa.
revoke all on public.events from anon, authenticated;
grant select on public.events to authenticated;
grant insert (
  id, area_id, slug, title, description, starts_at, duration_minutes,
  cover_path, cover_mime, plan_ids
) on public.events to authenticated;
grant update (
  title, description, starts_at, duration_minutes,
  cover_path, cover_mime, plan_ids, status
) on public.events to authenticated;

-- ── Dados de teste (como postgres, sem RLS) ─────────────────────────────────

insert into auth.users (id, email) values
  ('00000000-0000-4000-a300-000000000001', 'criador@eventos.vippin'),
  ('00000000-0000-4000-a300-000000000002', 'membro-a@eventos.vippin'),
  ('00000000-0000-4000-a300-000000000003', 'membro-b@eventos.vippin'),
  ('00000000-0000-4000-a300-000000000005', 'removido@eventos.vippin'),
  ('00000000-0000-4000-a300-000000000006', 'estranho@eventos.vippin');

-- Com os dados para receber: publicar a área exige (20261228).
insert into public.profiles (id, email, role, creator_name, slug, name, birth_date, pix_key, pix_key_type) values
  ('00000000-0000-4000-a300-000000000001', 'criador@eventos.vippin', 'creator', 'Criadora', 'criadoraeventos', 'Criador Teste da Silva', '1990-01-01', '123.456.789-09', 'cpf');

insert into public.profiles (id, email, role, name) values
  ('00000000-0000-4000-a300-000000000002', 'membro-a@eventos.vippin', 'consumer', 'Ana'),
  ('00000000-0000-4000-a300-000000000003', 'membro-b@eventos.vippin', 'consumer', 'Bia'),
  ('00000000-0000-4000-a300-000000000005', 'removido@eventos.vippin', 'consumer', 'Rui'),
  ('00000000-0000-4000-a300-000000000006', 'estranho@eventos.vippin', 'consumer', 'Edu');

insert into public.member_areas (id, creator_id, name, status) values
  ('00000000-0000-4000-b300-000000000001', '00000000-0000-4000-a300-000000000001', 'Clube eventos', 'active');

insert into public.member_plans (id, area_id, name, price_cents) values
  ('00000000-0000-4000-c300-00000000000a', '00000000-0000-4000-b300-000000000001', 'Plano A', 1990),
  ('00000000-0000-4000-c300-00000000000b', '00000000-0000-4000-b300-000000000001', 'Plano B', 4990);

insert into public.memberships (area_id, plan_id, user_id, status, canceled_at) values
  ('00000000-0000-4000-b300-000000000001', '00000000-0000-4000-c300-00000000000a', '00000000-0000-4000-a300-000000000002', 'ativa', null),
  ('00000000-0000-4000-b300-000000000001', '00000000-0000-4000-c300-00000000000b', '00000000-0000-4000-a300-000000000003', 'ativa', null),
  ('00000000-0000-4000-b300-000000000001', '00000000-0000-4000-c300-00000000000a', '00000000-0000-4000-a300-000000000005', 'cancelada', now());

-- ── Criador ─────────────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a300-000000000001","role":"authenticated"}', true);

do $$
declare
  area uuid := '00000000-0000-4000-b300-000000000001';
  saved public.events%rowtype;
begin
  insert into public.events (id, area_id, slug, title, starts_at, duration_minutes)
  values ('00000000-0000-4000-e300-000000000001', area, 'aberto', '  Aberto  ', now() + interval '10 minutes', 60)
  returning * into saved;
  assert saved.title = 'Aberto', 'título é aparado';
  assert saved.reminder_24h_sent_at is not null, 'evento em < 24 h não recebe lembrete de 24 h';

  insert into public.events (id, area_id, slug, title, starts_at, plan_ids)
  values ('00000000-0000-4000-e300-000000000002', area, 'vip', 'Vip', now() + interval '20 hours',
          array['00000000-0000-4000-c300-00000000000b']::uuid[]);

  insert into public.events (id, area_id, slug, title, starts_at)
  values ('00000000-0000-4000-e300-000000000003', area, 'longe', 'Longe', now() + interval '3 days')
  returning * into saved;
  assert saved.reminder_24h_sent_at is null, 'evento em 3 dias espera o lembrete de 24 h';

  insert into public.event_private_links (event_id, meet_url) values
    ('00000000-0000-4000-e300-000000000001', 'https://meet.google.com/abc-defg-hij'),
    ('00000000-0000-4000-e300-000000000002', 'https://meet.google.com/vip-vipv-vip');

  assert (select count(*) from public.event_private_links) = 2, 'criador lê os próprios links';
  assert (select count(*) from public.events where area_id = area) = 3, 'criador vê todos os eventos';

  -- CHECKs.
  begin
    insert into public.event_private_links (event_id, meet_url)
    values ('00000000-0000-4000-e300-000000000003', 'https://zoom.us/j/123');
    assert false, 'link que não é do Meet deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.events (area_id, slug, title, starts_at, duration_minutes)
    values (area, 'curto', 'Curto', now() + interval '1 day', 5);
    assert false, 'duração < 15 min deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.events (area_id, slug, title, starts_at)
    values (area, 'aberto', 'Repetido', now() + interval '1 day');
    assert false, 'slug repetido na área deveria falhar';
  exception when unique_violation then null;
  end;

  begin
    insert into public.events (area_id, slug, title, starts_at, plan_ids)
    values (area, 'outro', 'Outro', now() + interval '1 day', array[gen_random_uuid()]);
    assert false, 'plano de outra área deveria falhar';
  exception when raise_exception then null;
  end;

  begin
    update public.events set cover_path = 'outra-pessoa/x/cover.png'
    where id = '00000000-0000-4000-e300-000000000003';
    assert false, 'capa fora da pasta do criador deveria falhar';
  exception when check_violation then null;
  end;

  -- Colunas do banco não se escrevem pelo browser.
  begin
    update public.events set reminder_15m_sent_at = null
    where id = '00000000-0000-4000-e300-000000000001';
    assert false, 'criador não zera lembrete';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ── Membro A (plano A) ──────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a300-000000000002","role":"authenticated"}', true);

do $$
begin
  assert (
    select array_agg(slug order by slug) from public.events
  ) = array['aberto', 'longe'], 'A: vê os eventos de todos, não o vip';
  assert (select count(*) from public.event_private_links) = 0, 'A: nunca lê o link direto';

  begin
    insert into public.events (area_id, slug, title, starts_at)
    values ('00000000-0000-4000-b300-000000000001', 'meu', 'Meu', now() + interval '1 day');
    assert false, 'membro não cria evento';
  exception when insufficient_privilege then null;
  end;

  update public.events set title = 'Hackeado' where slug = 'aberto';
  assert (select title from public.events where slug = 'aberto') = 'Aberto', 'membro não edita evento';
end $$;

-- ── Membro B (plano B) ──────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a300-000000000003","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.events) = 3, 'B: vê os três (vip é do plano B)';
  assert (select count(*) from public.event_private_links) = 0, 'B: nunca lê o link direto';
end $$;

-- ── Removido e estranho ─────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a300-000000000005","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.events) = 0, 'removido: não vê eventos';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a300-000000000006","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.events) = 0, 'estranho: não vê eventos';
  assert (select count(*) from public.event_private_links) = 0, 'estranho: não lê links';
end $$;

-- ── Notificações e lembretes (como postgres) ────────────────────────────────

reset role;

do $$
declare
  first_run integer;
  second_run integer;
begin
  assert (
    select count(*) from public.notifications
    where type = 'event_created' and metadata->>'eventId' = '00000000-0000-4000-e300-000000000002'
  ) = 1, 'evento vip avisa só o membro B';
  assert (
    select count(*) from public.notifications
    where type = 'event_created' and metadata->>'eventId' = '00000000-0000-4000-e300-000000000001'
  ) = 2, 'evento aberto avisa A e B (não o removido nem o criador)';
  assert (
    select href from public.notifications
    where type = 'event_created' and metadata->>'eventId' = '00000000-0000-4000-e300-000000000001'
    limit 1
  ) = '/@criadoraeventos/membros/agenda/aberto', 'aviso leva para a página do evento';

  -- Lembrete de 24 h: força o vip a ainda não ter recebido.
  update public.events set reminder_24h_sent_at = null
  where id = '00000000-0000-4000-e300-000000000002';

  first_run := private.send_event_reminders();
  second_run := private.send_event_reminders();
  assert second_run = 0, 'rodar de novo não duplica';

  assert (
    select count(*) from public.notifications
    where type = 'event_reminder_24h' and metadata->>'eventId' = '00000000-0000-4000-e300-000000000002'
  ) = 1, 'lembrete de 24 h do vip vai só para B';
  assert (
    select count(*) from public.notifications
    where type = 'event_reminder_15m' and metadata->>'eventId' = '00000000-0000-4000-e300-000000000001'
  ) = 3, 'lembrete de 15 min vai para A, B e o criador';
  assert not exists (
    select 1 from public.notifications
    where type like 'event_%' and (body like '%meet.google%' or title like '%meet.google%')
  ), 'link do Meet nunca vai na notificação';
  assert (
    select count(*) from public.notifications
    where metadata->>'eventId' = '00000000-0000-4000-e300-000000000003'
      and type like 'event_reminder%'
  ) = 0, 'evento em 3 dias ainda sem lembrete';

  -- Remarcar zera os lembretes.
  update public.events set starts_at = now() + interval '2 days'
  where id = '00000000-0000-4000-e300-000000000001';
  assert (
    select reminder_15m_sent_at is null and reminder_24h_sent_at is null
    from public.events where id = '00000000-0000-4000-e300-000000000001'
  ), 'remarcar zera os lembretes';

  -- Cancelar avisa e não volta.
  update public.events set status = 'cancelled'
  where id = '00000000-0000-4000-e300-000000000003';
  assert (
    select cancelled_at is not null from public.events
    where id = '00000000-0000-4000-e300-000000000003'
  ), 'cancelar preenche cancelled_at';
  assert (
    select count(*) from public.notifications
    where type = 'event_cancelled' and metadata->>'eventId' = '00000000-0000-4000-e300-000000000003'
  ) = 2, 'cancelamento avisa A e B';

  begin
    update public.events set status = 'scheduled'
    where id = '00000000-0000-4000-e300-000000000003';
    assert false, 'evento cancelado não volta';
  exception when check_violation then null;
  end;

  -- Cancelado não recebe lembrete.
  update public.events set starts_at = now() + interval '5 minutes'
  where id = '00000000-0000-4000-e300-000000000003';
  perform private.send_event_reminders();
  assert (
    select count(*) from public.notifications
    where type like 'event_reminder%' and metadata->>'eventId' = '00000000-0000-4000-e300-000000000003'
  ) = 0, 'cancelado não recebe lembrete';
end $$;

select 'events_rls: tudo certo' as resultado;

rollback;
