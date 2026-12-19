-- Testes de RLS da área de membros (issue #25, entrega 1).
--
-- Como rodar: cole no SQL Editor do Supabase (ou `psql` como postgres) num
-- projeto com as migrations aplicadas. Tudo roda numa transação e termina em
-- ROLLBACK: nada fica no banco. Se alguma regra falhar, o `assert` aborta com
-- a mensagem do caso.
--
-- Personagens: criador (dono da área), membro A (plano A), membro B (plano B),
-- expirado (active_until no passado), removido (cancelada), estranho (não
-- membro) e anônimo.

begin;

-- Projetos novos do Supabase não dão permissão de tabela a anon/authenticated
-- por padrão. Aqui damos as permissões antigas só dentro desta transação (o
-- ROLLBACK desfaz), para testar a RLS em qualquer projeto.
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;

-- ── Dados de teste (como postgres, sem RLS) ─────────────────────────────────

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'criador@teste.vippin'),
  ('00000000-0000-4000-a000-000000000002', 'membro-a@teste.vippin'),
  ('00000000-0000-4000-a000-000000000003', 'membro-b@teste.vippin'),
  ('00000000-0000-4000-a000-000000000004', 'expirado@teste.vippin'),
  ('00000000-0000-4000-a000-000000000005', 'removido@teste.vippin'),
  ('00000000-0000-4000-a000-000000000006', 'estranho@teste.vippin');

-- Com os dados para receber: publicar a área exige (20261228).
insert into public.profiles (id, email, role, creator_name, slug, name, birth_date, pix_key, pix_key_type) values
  ('00000000-0000-4000-a000-000000000001', 'criador@teste.vippin', 'creator', 'Criador Teste', 'criadorteste', 'Criador Teste da Silva', '1990-01-01', '123.456.789-09', 'cpf');

insert into public.profiles (id, email, role) values
  ('00000000-0000-4000-a000-000000000002', 'membro-a@teste.vippin', 'consumer'),
  ('00000000-0000-4000-a000-000000000003', 'membro-b@teste.vippin', 'consumer'),
  ('00000000-0000-4000-a000-000000000004', 'expirado@teste.vippin', 'consumer'),
  ('00000000-0000-4000-a000-000000000005', 'removido@teste.vippin', 'consumer'),
  ('00000000-0000-4000-a000-000000000006', 'estranho@teste.vippin', 'consumer');

insert into public.member_areas (id, creator_id, name, status) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001', 'Clube teste', 'active');

insert into public.member_plans (id, area_id, name, price_cents) values
  ('00000000-0000-4000-c000-00000000000a', '00000000-0000-4000-b000-000000000001', 'Plano A', 1990),
  ('00000000-0000-4000-c000-00000000000b', '00000000-0000-4000-b000-000000000001', 'Plano B', 4990);

insert into public.memberships (area_id, plan_id, user_id, status, active_until, canceled_at) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-00000000000a', '00000000-0000-4000-a000-000000000002', 'ativa', null, null),
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-00000000000b', '00000000-0000-4000-a000-000000000003', 'ativa', now() + interval '30 days', null),
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-00000000000a', '00000000-0000-4000-a000-000000000004', 'ativa', now() - interval '1 day', null),
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-00000000000a', '00000000-0000-4000-a000-000000000005', 'cancelada', null, now());

-- ── CHECKs e triggers ───────────────────────────────────────────────────────

do $$
begin
  begin
    insert into public.member_plans (area_id, name, price_cents)
    values ('00000000-0000-4000-b000-000000000001', 'Barato', 100);
    assert false, 'preço abaixo do mínimo deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.memberships (area_id, plan_id, user_id)
    values ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-00000000000a', '00000000-0000-4000-a000-000000000001');
    assert false, 'o criador não pode ser membro da própria área';
  exception when check_violation then null;
  end;

  begin
    update public.memberships set status = 'cancelada'
    where user_id = '00000000-0000-4000-a000-000000000002';
    assert false, 'cancelada sem canceled_at deveria falhar';
  exception when check_violation then null;
  end;
end $$;

-- ── Membro A ────────────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000002","role":"authenticated"}', true);

do $$
begin
  assert private.has_membership_access('00000000-0000-4000-b000-000000000001'), 'A: acesso à área';
  assert private.has_membership_access('00000000-0000-4000-b000-000000000001', array['00000000-0000-4000-c000-00000000000a']::uuid[]), 'A: acesso ao plano A';
  assert not private.has_membership_access('00000000-0000-4000-b000-000000000001', array['00000000-0000-4000-c000-00000000000b']::uuid[]), 'A: sem acesso a conteúdo só do plano B';
  assert (select count(*) from public.memberships) = 1, 'A: só vê a própria membership';
end $$;

do $$
begin
  insert into public.memberships (area_id, plan_id, user_id)
  values ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-00000000000b', '00000000-0000-4000-a000-000000000006');
  assert false, 'A: browser não insere memberships';
exception when insufficient_privilege then null;
end $$;

do $$
declare
  changed integer;
begin
  update public.memberships set active_until = now() + interval '10 years'
  where user_id = '00000000-0000-4000-a000-000000000002';
  get diagnostics changed = row_count;
  assert changed = 0, 'A: não estende o próprio acesso';
end $$;

reset role;

-- ── Expirado e removido ─────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000004","role":"authenticated"}', true);
do $$ begin
  assert not private.has_membership_access('00000000-0000-4000-b000-000000000001'), 'expirado: sem acesso';
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000005","role":"authenticated"}', true);
do $$ begin
  assert not private.has_membership_access('00000000-0000-4000-b000-000000000001'), 'removido: sem acesso';
end $$;
reset role;

-- ── Estranho ────────────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000006","role":"authenticated"}', true);
do $$ begin
  assert not private.has_membership_access('00000000-0000-4000-b000-000000000001'), 'estranho: sem acesso';
  assert (select count(*) from public.memberships) = 0, 'estranho: não vê memberships';
  assert (select count(*) from public.member_plans where area_id = '00000000-0000-4000-b000-000000000001') = 2, 'estranho: vê os planos ativos da área publicada';
end $$;

do $$
declare
  changed integer;
begin
  update public.member_areas set name = 'Invadida' where id = '00000000-0000-4000-b000-000000000001';
  get diagnostics changed = row_count;
  assert changed = 0, 'estranho: não edita a área';
end $$;
reset role;

-- ── Criador ─────────────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}', true);
do $$ begin
  assert private.has_membership_access('00000000-0000-4000-b000-000000000001', array['00000000-0000-4000-c000-00000000000b']::uuid[]), 'criador: acesso a tudo';
  assert (select count(*) from public.memberships) = 4, 'criador: vê todos os membros';
end $$;

-- Arquivar o plano A: some para o público, mas não para quem está nele.
update public.member_plans set is_active = false where id = '00000000-0000-4000-c000-00000000000a';
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000002","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.member_plans where id = '00000000-0000-4000-c000-00000000000a') = 1, 'A: ainda vê o próprio plano arquivado';
end $$;
reset role;

-- ── Área em rascunho ────────────────────────────────────────────────────────

update public.member_areas set status = 'draft' where id = '00000000-0000-4000-b000-000000000001';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000003","role":"authenticated"}', true);
do $$ begin
  assert not private.has_membership_access('00000000-0000-4000-b000-000000000001'), 'B: área em rascunho não dá acesso';
  assert (select count(*) from public.member_areas where id = '00000000-0000-4000-b000-000000000001') = 0, 'B: rascunho não aparece';
end $$;
reset role;

-- ── Anônimo ─────────────────────────────────────────────────────────────────

update public.member_areas set status = 'active' where id = '00000000-0000-4000-b000-000000000001';

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  assert (select count(*) from public.member_areas where id = '00000000-0000-4000-b000-000000000001') = 1, 'anon: vê a área publicada';
  assert (select count(*) from public.memberships) = 0, 'anon: não vê memberships';
end $$;
reset role;

select 'member area RLS: ok' as result;

rollback;
