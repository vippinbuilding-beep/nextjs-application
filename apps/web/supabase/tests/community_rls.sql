-- Testes de RLS da comunidade (issue #25, entrega 2).
--
-- Como rodar: cole no SQL Editor do Supabase (ou `psql` como postgres) num
-- projeto com as migrations aplicadas. Tudo roda numa transação e termina em
-- ROLLBACK. Se alguma regra falhar, o `assert` aborta com a mensagem do caso.
--
-- Personagens: criador, membro A (plano A), membro B (plano B), removido e
-- estranho. Canais: #avisos e #geral (criados pelo trigger) e #vip (só plano B).

begin;

-- Projetos novos do Supabase não dão permissão de tabela a anon/authenticated
-- por padrão. Aqui damos as permissões antigas só dentro desta transação (o
-- ROLLBACK desfaz), para testar a RLS em qualquer projeto.
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;

-- ── Dados de teste (como postgres, sem RLS) ─────────────────────────────────

insert into auth.users (id, email) values
  ('00000000-0000-4000-a100-000000000001', 'criador@comunidade.vippin'),
  ('00000000-0000-4000-a100-000000000002', 'membro-a@comunidade.vippin'),
  ('00000000-0000-4000-a100-000000000003', 'membro-b@comunidade.vippin'),
  ('00000000-0000-4000-a100-000000000005', 'removido@comunidade.vippin'),
  ('00000000-0000-4000-a100-000000000006', 'estranho@comunidade.vippin');

-- Com os dados para receber: publicar a área exige (20261228).
insert into public.profiles (id, email, role, creator_name, slug, name, birth_date, pix_key, pix_key_type) values
  ('00000000-0000-4000-a100-000000000001', 'criador@comunidade.vippin', 'creator', 'Criadora', 'criadoracomunidade', 'Criador Teste da Silva', '1990-01-01', '123.456.789-09', 'cpf');

insert into public.profiles (id, email, role, name) values
  ('00000000-0000-4000-a100-000000000002', 'membro-a@comunidade.vippin', 'consumer', 'Ana'),
  ('00000000-0000-4000-a100-000000000003', 'membro-b@comunidade.vippin', 'consumer', 'Bia'),
  ('00000000-0000-4000-a100-000000000005', 'removido@comunidade.vippin', 'consumer', 'Rui'),
  ('00000000-0000-4000-a100-000000000006', 'estranho@comunidade.vippin', 'consumer', 'Edu');

insert into public.member_areas (id, creator_id, name, status) values
  ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000001', 'Clube comunidade', 'active');

insert into public.member_plans (id, area_id, name, price_cents) values
  ('00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-b100-000000000001', 'Plano A', 1990),
  ('00000000-0000-4000-c100-00000000000b', '00000000-0000-4000-b100-000000000001', 'Plano B', 4990);

-- `created_at` no passado: dentro da transação `now()` não muda, e as não
-- lidas contam a partir da entrada na área.
insert into public.memberships (area_id, plan_id, user_id, status, canceled_at, created_at) values
  ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-a100-000000000002', 'ativa', null, now() - interval '1 day'),
  ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000b', '00000000-0000-4000-a100-000000000003', 'ativa', null, now() - interval '1 day'),
  ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-a100-000000000005', 'cancelada', now(), now() - interval '1 day');

insert into public.community_channels (id, area_id, name, post_policy, plan_ids, position) values
  ('00000000-0000-4000-d100-000000000003', '00000000-0000-4000-b100-000000000001', 'vip', 'members',
   array['00000000-0000-4000-c100-00000000000b']::uuid[], 2);

-- Canais padrão e CHECKs.
do $$
begin
  assert (
    select count(*) from public.community_channels
    where area_id = '00000000-0000-4000-b100-000000000001' and name in ('avisos', 'geral')
  ) = 2, 'trigger cria #avisos e #geral';

  assert (
    select post_policy from public.community_channels
    where area_id = '00000000-0000-4000-b100-000000000001' and name = 'avisos'
  ) = 'creator_only', '#avisos é só do criador';

  begin
    insert into public.community_channels (area_id, name)
    values ('00000000-0000-4000-b100-000000000001', 'Nome Inválido!');
    assert false, 'nome de canal fora do formato deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.community_channels (area_id, name, plan_ids)
    values ('00000000-0000-4000-b100-000000000001', 'outro', array[gen_random_uuid()]);
    assert false, 'plano de outra área deveria falhar';
  exception when raise_exception then null;
  end;
end $$;

-- Ids fixos para os canais padrão (ainda sem posts apontando para eles).
update public.community_channels set id = '00000000-0000-4000-d100-000000000001'
where area_id = '00000000-0000-4000-b100-000000000001' and name = 'avisos';
update public.community_channels set id = '00000000-0000-4000-d100-000000000002'
where area_id = '00000000-0000-4000-b100-000000000001' and name = 'geral';

-- ── Membro A (plano A) ──────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000002","role":"authenticated"}', true);

do $$
declare
  geral uuid := '00000000-0000-4000-d100-000000000002';
  avisos uuid := '00000000-0000-4000-d100-000000000001';
  vip uuid := '00000000-0000-4000-d100-000000000003';
  saved public.community_posts%rowtype;
begin
  assert (select count(*) from public.community_channels) = 2, 'A: vê #avisos e #geral, não #vip';

  -- Post em #geral, citando B (tem acesso) e o estranho (não tem: some).
  insert into public.community_posts (id, channel_id, area_id, author_id, body, mentions)
  values (
    '00000000-0000-4000-e100-000000000001', geral, '00000000-0000-4000-b100-000000000001',
    '00000000-0000-4000-a100-000000000002', 'Oi @bia e @edu',
    array['00000000-0000-4000-a100-000000000003', '00000000-0000-4000-a100-000000000006']::uuid[]
  )
  returning * into saved;
  assert saved.mentions = array['00000000-0000-4000-a100-000000000003']::uuid[], 'A: menção a quem não vê o canal é descartada';

  begin
    insert into public.community_posts (channel_id, area_id, author_id, body)
    values (avisos, '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000002', 'Aviso falso');
    assert false, 'A: não publica post novo em #avisos';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.community_posts (channel_id, area_id, author_id, body)
    values (vip, '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000002', 'Entrei?');
    assert false, 'A: não publica em #vip (plano B)';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.community_posts (channel_id, area_id, author_id, body)
    values (geral, '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000003', 'Sou a B');
    assert false, 'A: não publica em nome de outra pessoa';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.community_posts (channel_id, area_id, author_id, body, attachments)
    values (
      geral, '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000002', 'img',
      '[{"path": "00000000-0000-4000-b100-000000000001/00000000-0000-4000-a100-000000000003/x.png"}]'
    );
    assert false, 'A: anexo fora da própria pasta deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.community_posts (channel_id, area_id, author_id, body)
    values (geral, '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000002', '   ');
    assert false, 'A: post vazio deveria falhar';
  exception when check_violation then null;
  end;

  -- Edita o próprio post: marca `edited_at`.
  update public.community_posts set body = 'Oi @bia (editado)'
  where id = '00000000-0000-4000-e100-000000000001';
  assert (select edited_at is not null from public.community_posts where id = '00000000-0000-4000-e100-000000000001'), 'A: edição marca edited_at';

  begin
    update public.community_posts set pinned_at = now()
    where id = '00000000-0000-4000-e100-000000000001';
    assert false, 'A: membro não fixa';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.community_posts set reply_count = 99
    where id = '00000000-0000-4000-e100-000000000001';
    assert false, 'A: contador de respostas é só do trigger';
  exception when raise_exception then null;
  end;
end $$;

reset role;

-- O criador publica um aviso (como postgres, para pegar o id do canal).
insert into public.community_posts (id, channel_id, area_id, author_id, body)
values ('00000000-0000-4000-e100-000000000002', '00000000-0000-4000-d100-000000000001',
        '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000001',
        'Live sexta às 20h!');

-- ── Membro B (plano B) ──────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000003","role":"authenticated"}', true);

do $$
declare
  avisos uuid := '00000000-0000-4000-d100-000000000001';
  changed integer;
begin
  assert (select count(*) from public.community_channels) = 3, 'B: vê os três canais (inclui #vip)';
  assert (select count(*) from public.community_posts where id = '00000000-0000-4000-e100-000000000001') = 1, 'B: lê o post de A';

  -- Resposta em thread de #avisos é permitida.
  insert into public.community_posts (id, channel_id, area_id, author_id, parent_id, body)
  values (
    '00000000-0000-4000-e100-000000000003', avisos, '00000000-0000-4000-b100-000000000001',
    '00000000-0000-4000-a100-000000000003', '00000000-0000-4000-e100-000000000002', 'Estarei lá'
  );
  assert (select reply_count from public.community_posts where id = '00000000-0000-4000-e100-000000000002') = 1, 'B: resposta soma no contador';

  -- Não edita nem apaga post de A.
  update public.community_posts set body = 'hackeado'
  where id = '00000000-0000-4000-e100-000000000001';
  get diagnostics changed = row_count;
  assert changed = 0, 'B: não edita post de A';

  update public.community_posts set deleted_at = now()
  where id = '00000000-0000-4000-e100-000000000001';
  get diagnostics changed = row_count;
  assert changed = 0, 'B: não apaga post de A';

  -- Reações.
  insert into public.community_reactions (post_id, user_id, emoji)
  values ('00000000-0000-4000-e100-000000000001', '00000000-0000-4000-a100-000000000003', '👍');

  begin
    insert into public.community_reactions (post_id, user_id, emoji)
    values ('00000000-0000-4000-e100-000000000001', '00000000-0000-4000-a100-000000000003', '💩');
    assert false, 'B: emoji fora da lista deveria falhar';
  exception when check_violation then null;
  end;

  begin
    insert into public.community_reactions (post_id, user_id, emoji)
    values ('00000000-0000-4000-e100-000000000001', '00000000-0000-4000-a100-000000000002', '❤️');
    assert false, 'B: não reage em nome de A';
  exception when insufficient_privilege then null;
  end;

  -- Não lidas: o aviso do criador conta em #avisos.
  assert (
    select unread_count from public.get_channel_unread_counts('00000000-0000-4000-b100-000000000001')
    where channel_id = avisos
  ) >= 1, 'B: aviso novo aparece como não lido';

  insert into public.community_channel_reads (channel_id, user_id)
  values (avisos, '00000000-0000-4000-a100-000000000003');
  assert (
    select unread_count from public.get_channel_unread_counts('00000000-0000-4000-b100-000000000001')
    where channel_id = avisos
  ) = 0, 'B: ao ler, zera';
end $$;

reset role;

-- ── Notificações (como postgres) ────────────────────────────────────────────

do $$
begin
  assert (
    select count(*) from public.notifications
    where type = 'community_mention' and user_id = '00000000-0000-4000-a100-000000000003'
  ) = 1, 'B recebeu a menção';
  assert (
    select count(*) from public.notifications
    where type = 'community_mention' and user_id = '00000000-0000-4000-a100-000000000006'
  ) = 0, 'estranho não recebe menção';
  assert (
    select count(*) from public.notifications
    where type = 'community_announcement'
      and metadata ->> 'postId' = '00000000-0000-4000-e100-000000000002'
  ) = 2, 'aviso vai para os dois membros ativos (não para o removido)';
  assert (
    select count(*) from public.notifications
    where type = 'community_reply' and user_id = '00000000-0000-4000-a100-000000000001'
  ) = 1, 'criador recebe a resposta no aviso';
end $$;

-- ── Criador: fixa e apaga ───────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000001","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.community_channels) = 3, 'criador vê todos os canais';

  update public.community_posts set pinned_at = now()
  where id = '00000000-0000-4000-e100-000000000001';
  assert (select pinned_at is not null from public.community_posts where id = '00000000-0000-4000-e100-000000000001'), 'criador fixa';

  begin
    update public.community_posts set body = 'reescrito pelo criador'
    where id = '00000000-0000-4000-e100-000000000001';
    assert false, 'criador não edita texto de outra pessoa';
  exception when insufficient_privilege then null;
  end;

  update public.community_posts set deleted_at = now()
  where id = '00000000-0000-4000-e100-000000000001';
  assert (
    select body = '' and attachments = '[]'::jsonb and pinned_at is null and deleted_by is not null
    from public.community_posts where id = '00000000-0000-4000-e100-000000000001'
  ), 'apagar vira lápide sem conteúdo';

  begin
    update public.community_posts set deleted_at = null
    where id = '00000000-0000-4000-e100-000000000001';
    assert false, 'lápide é definitiva';
  exception when raise_exception then null;
  end;
end $$;

reset role;

-- ── Silenciado ──────────────────────────────────────────────────────────────

update public.memberships set muted_until = now() + interval '1 day'
where user_id = '00000000-0000-4000-a100-000000000002';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000002","role":"authenticated"}', true);
do $$
begin
  insert into public.community_posts (channel_id, area_id, author_id, body)
  values ('00000000-0000-4000-d100-000000000002', '00000000-0000-4000-b100-000000000001',
          '00000000-0000-4000-a100-000000000002', 'Ainda falo?');
  assert false, 'silenciado não publica';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  assert (select count(*) from public.community_channels) = 2, 'silenciado continua lendo';
end $$;
reset role;

-- ── Removido e estranho ─────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000005","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.community_channels) = 0, 'removido: nenhum canal';
  assert (select count(*) from public.community_posts) = 0, 'removido: nenhum post';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000006","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.community_channels) = 0, 'estranho: nenhum canal';
  assert (select count(*) from public.community_posts) = 0, 'estranho: nenhum post';
  assert (select count(*) from public.community_reactions) = 0, 'estranho: nenhuma reação';
end $$;
do $$
begin
  insert into public.community_posts (channel_id, area_id, author_id, body)
  values ('00000000-0000-4000-d100-000000000002', '00000000-0000-4000-b100-000000000001',
          '00000000-0000-4000-a100-000000000006', 'Oi?');
  assert false, 'estranho não publica';
exception when insufficient_privilege then null;
end $$;
reset role;

-- ── Anônimo ─────────────────────────────────────────────────────────────────

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  assert (select count(*) from public.community_channels) = 0, 'anônimo: nenhum canal';
  assert (select count(*) from public.community_posts) = 0, 'anônimo: nenhum post';
end $$;
reset role;

rollback;
