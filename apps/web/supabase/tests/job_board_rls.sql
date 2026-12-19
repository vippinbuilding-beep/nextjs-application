-- Testes de RLS das vagas de edição de vídeo (docs/vagas-edicao, PR 1).
--
-- Como rodar: cole no SQL Editor do Supabase (ou `psql` como postgres) num
-- projeto com as migrations aplicadas. Tudo roda numa transação e termina em
-- ROLLBACK: nada fica no banco. Se alguma regra falhar, o `assert` aborta com
-- a mensagem do caso.
--
-- Personagens: criador com a página de vagas ligada, membro ativo dessa área,
-- membro cancelado, membro de outra área (sem a página), criador da outra área
-- e anônimo.
--
-- Diferente dos outros testes desta pasta, aqui NÃO damos SELECT em todas as
-- tabelas para anon/authenticated: o teste depende dos privilégios por coluna
-- da migration (`job_posts` não pode entregar `raw_text`).

begin;

-- Só as tabelas de apoio que os personagens leem (as de vagas ficam com os
-- privilégios da migration).
grant select on public.member_areas, public.member_plans, public.memberships, public.profiles
  to anon, authenticated;

-- ── Dados de teste (como postgres, sem RLS) ─────────────────────────────────

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000000a1', 'criador-vagas@teste.vippin'),
  ('00000000-0000-4000-a000-0000000000a2', 'membro-vagas@teste.vippin'),
  ('00000000-0000-4000-a000-0000000000a3', 'cancelado-vagas@teste.vippin'),
  ('00000000-0000-4000-a000-0000000000a4', 'criador-outro@teste.vippin'),
  ('00000000-0000-4000-a000-0000000000a5', 'membro-outro@teste.vippin');

insert into public.profiles (id, email, role, creator_name, slug, name, birth_date, pix_key, pix_key_type) values
  ('00000000-0000-4000-a000-0000000000a1', 'criador-vagas@teste.vippin', 'creator', 'Criador Vagas', 'criadorvagas', 'Criador Vagas da Silva', '1990-01-01', '123.456.789-09', 'cpf'),
  ('00000000-0000-4000-a000-0000000000a4', 'criador-outro@teste.vippin', 'creator', 'Criador Outro', 'criadoroutro', 'Criador Outro da Silva', '1990-01-01', '987.654.321-00', 'cpf');

insert into public.profiles (id, email, role) values
  ('00000000-0000-4000-a000-0000000000a2', 'membro-vagas@teste.vippin', 'consumer'),
  ('00000000-0000-4000-a000-0000000000a3', 'cancelado-vagas@teste.vippin', 'consumer'),
  ('00000000-0000-4000-a000-0000000000a5', 'membro-outro@teste.vippin', 'consumer');

insert into public.member_areas (id, creator_id, name, status) values
  ('00000000-0000-4000-b000-0000000000b1', '00000000-0000-4000-a000-0000000000a1', 'Clube com vagas', 'active'),
  ('00000000-0000-4000-b000-0000000000b2', '00000000-0000-4000-a000-0000000000a4', 'Clube sem vagas', 'active');

insert into public.member_plans (id, area_id, name, price_cents) values
  ('00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-b000-0000000000b1', 'Plano vagas', 1990),
  ('00000000-0000-4000-c000-0000000000c2', '00000000-0000-4000-b000-0000000000b2', 'Plano outro', 1990);

insert into public.memberships (area_id, plan_id, user_id, status, canceled_at) values
  ('00000000-0000-4000-b000-0000000000b1', '00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000000a2', 'ativa', null),
  ('00000000-0000-4000-b000-0000000000b1', '00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000000a3', 'cancelada', now()),
  ('00000000-0000-4000-b000-0000000000b2', '00000000-0000-4000-c000-0000000000c2', '00000000-0000-4000-a000-0000000000a5', 'ativa', null);

insert into public.member_area_pages (area_id, page) values
  ('00000000-0000-4000-b000-0000000000b1', 'jobs');

insert into public.job_posts (
  id, source, url, posted_at, raw_title, raw_text, triage, triage_version,
  visible, is_open, title, summary, format, work_mode, lang, origin
) values
  ('ytjobs-teste-1', 'ytjobs', 'https://ytjobs.co/job/teste-1', now(), 'Video editor', 'texto original secreto',
   '{}'::jsonb, 1, true, true, 'Editor de vídeos longos', 'Resumo', 'Vídeo longo', 'remota', 'en', 'gringa'),
  ('ytjobs-teste-2', 'ytjobs', 'https://ytjobs.co/job/teste-2', now(), 'Descartada', 'não é vaga',
   '{}'::jsonb, 1, false, true, null, null, null, null, null, null),
  ('reddit-teste-3', 'reddit', 'https://www.reddit.com/r/forhire/teste-3', now() - interval '30 days', 'Fechada', 'vaga antiga',
   '{}'::jsonb, 1, true, false, 'Vaga fechada', 'Resumo', 'Shorts', 'remota', 'en', 'gringa');

-- ── CHECKs ─────────────────────────────────────────────────────────────────

do $$
begin
  begin
    insert into public.job_posts (id, source, url, posted_at, raw_title, raw_text)
    values ('ytjobs-http', 'ytjobs', 'http://ytjobs.co/job/1', now(), 't', 'x');
    assert false, 'link sem https deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.job_posts (id, source, url, posted_at, raw_title, raw_text)
    values ('discord-1', 'discord', 'https://discord.com/x', now(), 't', 'x');
    assert false, 'fonte fora da lista deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.job_posts (id, source, url, posted_at, raw_title, raw_text)
    values ('linkedin-1', 'ytjobs', 'https://ytjobs.co/job/1', now(), 't', 'x');
    assert false, 'id precisa começar pela fonte';
  exception when check_violation then null;
  end;

  begin
    insert into public.job_posts (id, source, url, posted_at, raw_title, raw_text, visible)
    values ('ytjobs-incompleta', 'ytjobs', 'https://ytjobs.co/job/2', now(), 't', 'x', true);
    assert false, 'visível sem triagem e título deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.job_posts (id, source, url, posted_at, raw_title, raw_text, pay_min_cents, pay_max_cents, pay_currency)
    values ('ytjobs-faixa', 'ytjobs', 'https://ytjobs.co/job/3', now(), 't', 'x', 50000, 10000, 'USD');
    assert false, 'faixa invertida deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.job_posts (id, source, url, posted_at, raw_title, raw_text, format)
    values ('ytjobs-formato', 'ytjobs', 'https://ytjobs.co/job/4', now(), 't', 'x', 'Vlog');
    assert false, 'formato fora da lista deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.member_area_pages (area_id, page)
    values ('00000000-0000-4000-b000-0000000000b2', 'cursos');
    assert false, 'página fora da lista deveria falhar';
  exception when check_violation then null;
  end;
end $$;

-- ── Membro ativo da área com a página ───────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a2","role":"authenticated"}', true);

do $$
begin
  assert private.has_jobs_board_access(), 'membro: tem acesso às vagas';
  assert (select count(*) from public.job_posts) = 1, 'membro: só vê a visível e aberta';
  assert (select title from public.job_posts) = 'Editor de vídeos longos', 'membro: lê o título';
  assert (select count(*) from public.job_board_status) = 1, 'membro: lê o status';
  assert (select count(*) from public.member_area_pages) = 1, 'membro: vê a página da área';
end $$;

do $$
begin
  perform raw_text from public.job_posts;
  assert false, 'membro: não lê o texto original';
exception when insufficient_privilege then null;
end $$;

do $$
begin
  perform triage from public.job_posts;
  assert false, 'membro: não lê a resposta da IA';
exception when insufficient_privilege then null;
end $$;

do $$
begin
  perform 1 from public.job_source_runs;
  assert false, 'membro: não lê o log das coletas';
exception when insufficient_privilege then null;
end $$;

do $$
begin
  insert into public.job_posts (id, source, url, posted_at, raw_title, raw_text)
  values ('ytjobs-browser', 'ytjobs', 'https://ytjobs.co/job/9', now(), 't', 'x');
  assert false, 'membro: browser não insere vaga';
exception when insufficient_privilege then null;
end $$;

reset role;

-- ── Dono da área com a página ───────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a1","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.job_posts) = 1, 'dono: vê as vagas da própria área';
end $$;

do $$
begin
  delete from public.member_area_pages where area_id = '00000000-0000-4000-b000-0000000000b1';
  assert false, 'dono: não desliga a página sozinho';
exception when insufficient_privilege then null;
end $$;

reset role;

-- ── Membro cancelado ────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a3","role":"authenticated"}', true);

do $$
begin
  assert not private.has_jobs_board_access(), 'cancelado: sem acesso';
  assert (select count(*) from public.job_posts) = 0, 'cancelado: não vê vagas';
  assert (select count(*) from public.job_board_status) = 0, 'cancelado: não vê o status';
end $$;

reset role;

-- ── Membro e dono de área sem a página ──────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a5","role":"authenticated"}', true);
do $$
begin
  assert (select count(*) from public.job_posts) = 0, 'membro de outra área: não vê vagas';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a4","role":"authenticated"}', true);
do $$
begin
  assert (select count(*) from public.job_posts) = 0, 'dono de outra área: não vê vagas';
end $$;

do $$
begin
  insert into public.member_area_pages (area_id, page)
  values ('00000000-0000-4000-b000-0000000000b2', 'jobs');
  assert false, 'dono: não liga a página na própria área sozinho';
exception when insufficient_privilege then null;
end $$;

reset role;

-- ── Anônimo ─────────────────────────────────────────────────────────────────

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
begin
  perform 1 from public.job_posts;
  assert false, 'anônimo: não lê vagas';
exception when insufficient_privilege then null;
end $$;

do $$
begin
  -- A apresentação pública mostra que a área publicada tem a página.
  assert (select count(*) from public.member_area_pages) = 1, 'anônimo: vê a página da área publicada';
end $$;

reset role;

rollback;
