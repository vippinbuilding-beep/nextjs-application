-- Testes da preview pública da área (`get_member_area_preview`) e do resumo
-- de "Minhas áreas" (`get_my_member_area_summaries`).
--
-- Como rodar: cole no SQL Editor do Supabase (ou `psql` como postgres) num
-- projeto com as migrations aplicadas. Tudo roda numa transação e termina em
-- ROLLBACK. Se alguma regra falhar, o `assert` aborta com a mensagem do caso.
--
-- Personagens: criadora (área ativa), membro A (plano A), removido
-- (cancelada), estranho, criador 2 (área em rascunho) e anônimo.
-- Área ativa: #avisos e #geral (do trigger; #geral restrito ao plano A).
-- Eventos da área ativa:
--   e1 passado, e2 cancelado (futuro), e3 acontecendo agora (só plano B),
--   e4 amanhã (descrição, capa e link do Meet), e5 em 2 dias, e6 em 3 dias.
-- A preview mostra e3, e4 e e5 (limite 3); e6 fica de fora pelo limite.

begin;

-- Projetos novos do Supabase não dão permissão de tabela a anon/authenticated
-- por padrão. Aqui damos as permissões antigas só dentro desta transação (o
-- ROLLBACK desfaz), para testar a RLS em qualquer projeto.
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;

-- ── Dados de teste (como postgres, sem RLS) ─────────────────────────────────

insert into auth.users (id, email) values
  ('00000000-0000-4000-a500-000000000001', 'criador@preview.vippin'),
  ('00000000-0000-4000-a500-000000000002', 'membro-a@preview.vippin'),
  ('00000000-0000-4000-a500-000000000005', 'removido@preview.vippin'),
  ('00000000-0000-4000-a500-000000000006', 'estranho@preview.vippin'),
  ('00000000-0000-4000-a500-000000000007', 'criador-2@preview.vippin');

-- Com os dados para receber: publicar a área exige (20261228).
insert into public.profiles (id, email, role, creator_name, slug, name, birth_date, pix_key, pix_key_type) values
  ('00000000-0000-4000-a500-000000000001', 'criador@preview.vippin', 'creator', 'Criadora', 'criadorapreview', 'Criador Teste da Silva', '1990-01-01', '123.456.789-09', 'cpf');

insert into public.profiles (id, email, role, creator_name, slug) values
  ('00000000-0000-4000-a500-000000000007', 'criador-2@preview.vippin', 'creator', 'Rascunho', 'criadorrascunho');

insert into public.profiles (id, email, role, name) values
  ('00000000-0000-4000-a500-000000000002', 'membro-a@preview.vippin', 'consumer', 'Ana'),
  ('00000000-0000-4000-a500-000000000005', 'removido@preview.vippin', 'consumer', 'Rui'),
  ('00000000-0000-4000-a500-000000000006', 'estranho@preview.vippin', 'consumer', 'Edu');

insert into public.member_areas (id, creator_id, name, status) values
  ('00000000-0000-4000-b500-000000000001', '00000000-0000-4000-a500-000000000001', 'Clube preview', 'active'),
  ('00000000-0000-4000-b500-000000000002', '00000000-0000-4000-a500-000000000007', 'Clube rascunho', 'draft');

insert into public.member_plans (id, area_id, name, price_cents, sort_order) values
  ('00000000-0000-4000-c500-00000000000a', '00000000-0000-4000-b500-000000000001', 'Plano A', 1990, 0),
  ('00000000-0000-4000-c500-00000000000b', '00000000-0000-4000-b500-000000000001', 'Plano B', 4990, 1),
  ('00000000-0000-4000-c500-00000000000c', '00000000-0000-4000-b500-000000000002', 'Plano rascunho', 1990, 0);

-- `created_at` no passado: dentro da transação `now()` não muda, e as não
-- lidas contam a partir da entrada na área. A também é membro da área em
-- rascunho (que não dá acesso enquanto não for publicada).
insert into public.memberships (area_id, plan_id, user_id, status, canceled_at, created_at) values
  ('00000000-0000-4000-b500-000000000001', '00000000-0000-4000-c500-00000000000a', '00000000-0000-4000-a500-000000000002', 'ativa', null, now() - interval '1 day'),
  ('00000000-0000-4000-b500-000000000001', '00000000-0000-4000-c500-00000000000a', '00000000-0000-4000-a500-000000000005', 'cancelada', now(), now() - interval '1 day'),
  ('00000000-0000-4000-b500-000000000002', '00000000-0000-4000-c500-00000000000c', '00000000-0000-4000-a500-000000000002', 'ativa', null, now() - interval '1 day');

-- Ids fixos para os canais padrão da área ativa; #geral só para o plano A.
update public.community_channels set id = '00000000-0000-4000-d500-000000000001'
where area_id = '00000000-0000-4000-b500-000000000001' and name = 'avisos';
update public.community_channels
set id = '00000000-0000-4000-d500-000000000002',
    plan_ids = array['00000000-0000-4000-c500-00000000000a']::uuid[]
where area_id = '00000000-0000-4000-b500-000000000001' and name = 'geral';
update public.community_channels set id = '00000000-0000-4000-d500-000000000003'
where area_id = '00000000-0000-4000-b500-000000000002' and name = 'geral';

-- Posts: 2 da criadora (não lidos para A), 1 da própria A (não conta) e 1 na
-- área em rascunho (não conta: sem acesso).
insert into public.community_posts (id, channel_id, area_id, author_id, body) values
  ('00000000-0000-4000-e500-000000000001', '00000000-0000-4000-d500-000000000001',
   '00000000-0000-4000-b500-000000000001', '00000000-0000-4000-a500-000000000001', 'Aviso do mês'),
  ('00000000-0000-4000-e500-000000000002', '00000000-0000-4000-d500-000000000002',
   '00000000-0000-4000-b500-000000000001', '00000000-0000-4000-a500-000000000001', 'Bom dia, turma'),
  ('00000000-0000-4000-e500-000000000003', '00000000-0000-4000-d500-000000000002',
   '00000000-0000-4000-b500-000000000001', '00000000-0000-4000-a500-000000000002', 'Bom dia!'),
  ('00000000-0000-4000-e500-000000000004', '00000000-0000-4000-d500-000000000003',
   '00000000-0000-4000-b500-000000000002', '00000000-0000-4000-a500-000000000007', 'Rascunho');

insert into public.events (id, area_id, slug, title, description, starts_at, duration_minutes, cover_path, cover_mime, plan_ids, status) values
  ('00000000-0000-4000-f500-000000000001', '00000000-0000-4000-b500-000000000001', 'passado', 'Passado', null,
   now() - interval '3 days', 60, null, null, null, 'scheduled'),
  ('00000000-0000-4000-f500-000000000002', '00000000-0000-4000-b500-000000000001', 'cancelado', 'Cancelado', null,
   now() + interval '12 hours', 60, null, null, null, 'cancelled'),
  ('00000000-0000-4000-f500-000000000003', '00000000-0000-4000-b500-000000000001', 'ao-vivo', 'Ao vivo vip', null,
   now() - interval '30 minutes', 60, null, null, array['00000000-0000-4000-c500-00000000000b']::uuid[], 'scheduled'),
  ('00000000-0000-4000-f500-000000000004', '00000000-0000-4000-b500-000000000001', 'amanha', 'Amanhã', 'Conteúdo pago secreto',
   now() + interval '1 day', 90,
   '00000000-0000-4000-a500-000000000001/00000000-0000-4000-b500-000000000001/capa-secreta.png', 'image/png', null, 'scheduled'),
  ('00000000-0000-4000-f500-000000000005', '00000000-0000-4000-b500-000000000001', 'depois', 'Depois', null,
   now() + interval '2 days', 60, null, null, null, 'scheduled'),
  ('00000000-0000-4000-f500-000000000006', '00000000-0000-4000-b500-000000000001', 'longe', 'Longe', null,
   now() + interval '3 days', 60, null, null, null, 'scheduled'),
  ('00000000-0000-4000-f500-000000000007', '00000000-0000-4000-b500-000000000002', 'rascunho', 'Evento rascunho', null,
   now() + interval '1 day', 60, null, null, null, 'scheduled');

insert into public.event_private_links (event_id, meet_url) values
  ('00000000-0000-4000-f500-000000000004', 'https://meet.google.com/abc-defg-hij');

-- ── Anônimo ─────────────────────────────────────────────────────────────────

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
declare
  preview jsonb := public.get_member_area_preview('00000000-0000-4000-b500-000000000001');
  ch_list jsonb := preview -> 'channels';
  ev_list jsonb := preview -> 'events';
  item jsonb;
begin
  assert preview is not null, 'anônimo: área ativa tem preview';
  assert (select array_agg(k order by k) from jsonb_object_keys(preview) as k)
    = array['channels', 'events'], 'anônimo: só canais e eventos no topo';

  -- Canais.
  assert jsonb_array_length(ch_list) = 2, 'anônimo: 2 canais';
  assert ch_list -> 0 ->> 'name' = 'avisos' and ch_list -> 1 ->> 'name' = 'geral',
    'anônimo: canais na ordem de position';
  assert ch_list -> 0 ->> 'postPolicy' = 'creator_only', 'anônimo: #avisos é do criador';
  assert ch_list -> 0 -> 'planNames' = '[]'::jsonb, 'anônimo: #avisos é de todos os planos';
  assert ch_list -> 1 -> 'planNames' = '["Plano A"]'::jsonb, 'anônimo: canal restrito traz o nome do plano';
  for item in select * from jsonb_array_elements(ch_list) loop
    assert (select array_agg(k order by k) from jsonb_object_keys(item) as k)
      = array['description', 'name', 'planNames', 'postPolicy'], 'anônimo: canal só com os campos liberados';
  end loop;

  -- Eventos: só os não cancelados que não acabaram, por início, até 3.
  assert jsonb_array_length(ev_list) = 3, 'anônimo: no máximo 3 eventos';
  assert ev_list -> 0 ->> 'id' = '00000000-0000-4000-f500-000000000003'
    and ev_list -> 1 ->> 'id' = '00000000-0000-4000-f500-000000000004'
    and ev_list -> 2 ->> 'id' = '00000000-0000-4000-f500-000000000005',
    'anônimo: em andamento e futuros, por ordem de início (sem passado, cancelado nem o 4º)';
  assert ev_list -> 0 -> 'planNames' = '["Plano B"]'::jsonb, 'anônimo: evento restrito traz o nome do plano';
  assert ev_list -> 1 -> 'planNames' = '[]'::jsonb, 'anônimo: evento de todos os planos';
  assert (ev_list -> 1 ->> 'hasCover')::boolean, 'anônimo: evento com capa';
  assert not (ev_list -> 2 ->> 'hasCover')::boolean, 'anônimo: evento sem capa';
  assert (ev_list -> 1 ->> 'durationMinutes')::integer = 90, 'anônimo: duração do evento';
  for item in select * from jsonb_array_elements(ev_list) loop
    assert (select array_agg(k order by k) from jsonb_object_keys(item) as k)
      = array['durationMinutes', 'hasCover', 'id', 'planNames', 'startsAt', 'title'],
      'anônimo: evento só com os campos liberados';
    assert not (item ? 'meetUrl'), 'anônimo: evento sem link do Meet';
    assert not (item ? 'description'), 'anônimo: evento sem descrição';
  end loop;

  assert preview::text not like '%meet.google.com%', 'anônimo: link do Meet não vaza';
  assert preview::text not like '%Conteúdo pago secreto%', 'anônimo: descrição do evento não vaza';
  assert preview::text not like '%capa-secreta%', 'anônimo: caminho da capa não vaza';
  assert preview::text not like '%Aviso do mês%' and preview::text not like '%Bom dia%',
    'anônimo: mensagens não vazam';

  assert public.get_member_area_preview('00000000-0000-4000-b500-000000000002') is null,
    'anônimo: área em rascunho devolve null';
  assert public.get_member_area_preview('00000000-0000-4000-b500-0000000000ff') is null,
    'anônimo: área inexistente devolve null';

  -- As tabelas continuam fechadas para o anônimo.
  assert (select count(*) from public.community_channels) = 0, 'anônimo: nenhum canal pela tabela';
  assert (select count(*) from public.events) = 0, 'anônimo: nenhum evento pela tabela';
end $$;

do $$
begin
  perform public.get_my_member_area_summaries();
  assert false, 'anônimo: não executa o resumo de "Minhas áreas"';
exception when insufficient_privilege then null;
end $$;

reset role;

-- ── Estranho (logado, sem membership) ───────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a500-000000000006","role":"authenticated"}', true);
do $$ begin
  assert public.get_member_area_preview('00000000-0000-4000-b500-000000000001') is not null,
    'estranho: área ativa tem preview';
  assert public.get_member_area_preview('00000000-0000-4000-b500-000000000002') is null,
    'estranho: área em rascunho devolve null';
  assert (select count(*) from public.get_my_member_area_summaries()) = 0,
    'estranho: resumo sem linhas';
end $$;
reset role;

-- ── Removido (membership cancelada) ─────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a500-000000000005","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.get_my_member_area_summaries()) = 0,
    'removido: resumo sem linhas';
end $$;
reset role;

-- ── Dono da área em rascunho ────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a500-000000000007","role":"authenticated"}', true);
do $$
declare
  preview jsonb := public.get_member_area_preview('00000000-0000-4000-b500-000000000002');
begin
  assert preview is not null, 'dono: vê a preview da própria área em rascunho';
  assert jsonb_array_length(preview -> 'channels') = 2, 'dono: canais da área em rascunho';
  assert jsonb_array_length(preview -> 'events') = 1
    and preview -> 'events' -> 0 ->> 'id' = '00000000-0000-4000-f500-000000000007',
    'dono: evento da área em rascunho';
end $$;
reset role;

-- ── Membro A ────────────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a500-000000000002","role":"authenticated"}', true);
do $$
declare
  summary record;
begin
  assert public.get_member_area_preview('00000000-0000-4000-b500-000000000002') is null,
    'A: membro da área em rascunho não vê a preview dela';

  -- Só a área ativa (a de rascunho não dá acesso).
  assert (select count(*) from public.get_my_member_area_summaries()) = 1, 'A: uma área no resumo';

  select * into summary from public.get_my_member_area_summaries();
  assert summary.area_id = '00000000-0000-4000-b500-000000000001', 'A: resumo da área ativa';
  assert summary.unread_count = 2, 'A: 2 mensagens novas (sem as próprias)';
  -- e3 (ao vivo) é só do plano B: o próximo que A vê é e4.
  assert summary.next_event_starts_at = now() + interval '1 day', 'A: próximo evento visível pelo plano';
end $$;

-- Depois de ler #avisos, sobra 1.
insert into public.community_channel_reads (channel_id, user_id, last_read_at)
values ('00000000-0000-4000-d500-000000000001', '00000000-0000-4000-a500-000000000002', now());
do $$ begin
  assert (select unread_count from public.get_my_member_area_summaries()) = 1,
    'A: leitura de um canal desconta do resumo';
end $$;
reset role;

rollback;
