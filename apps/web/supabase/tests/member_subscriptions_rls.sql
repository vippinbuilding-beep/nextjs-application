-- Testes das assinaturas da área de membros (issue #25, PR 7, entrega 07a).
--
-- Como rodar: cole no SQL Editor do Supabase (ou `psql` como postgres) num
-- projeto com as migrations aplicadas (até `20261228`). Tudo roda numa
-- transação e termina em ROLLBACK: nada fica no banco. Se alguma regra
-- falhar, o `assert` aborta com a mensagem do caso.
--
-- Personagens: criador (dono da área), assinante (assinatura ativa),
-- inadimplente (cobrança falhou, ainda no prazo), inadimplente vencido,
-- estranho (não membro).

begin;

-- Sem `grant` geral: as migrations dão as permissões explícitas destas
-- tabelas, e o teste confere que o browser não recebe mais que isso. (As
-- tabelas antigas usadas no cenário só são escritas como postgres.)

-- ── Dados de teste (como postgres, sem RLS) ─────────────────────────────────

insert into auth.users (id, email) values
  ('00000000-0000-4000-a100-000000000001', 'criador@teste.vippin'),
  ('00000000-0000-4000-a100-000000000002', 'assinante@teste.vippin'),
  ('00000000-0000-4000-a100-000000000003', 'inadimplente@teste.vippin'),
  ('00000000-0000-4000-a100-000000000004', 'vencido@teste.vippin'),
  ('00000000-0000-4000-a100-000000000005', 'estranho@teste.vippin');

-- Com os dados para receber: publicar a área exige (20261228).
insert into public.profiles (id, email, role, creator_name, slug, name, birth_date, pix_key, pix_key_type) values
  ('00000000-0000-4000-a100-000000000001', 'criador@teste.vippin', 'creator', 'Criador Teste', 'criadorassinatura', 'Criador Teste da Silva', '1990-01-01', '123.456.789-09', 'cpf');

insert into public.profiles (id, email, role) values
  ('00000000-0000-4000-a100-000000000002', 'assinante@teste.vippin', 'consumer'),
  ('00000000-0000-4000-a100-000000000003', 'inadimplente@teste.vippin', 'consumer'),
  ('00000000-0000-4000-a100-000000000004', 'vencido@teste.vippin', 'consumer'),
  ('00000000-0000-4000-a100-000000000005', 'estranho@teste.vippin', 'consumer');

insert into public.member_areas (id, creator_id, name, status) values
  ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000001', 'Clube assinatura', 'active');

insert into public.member_plans (id, area_id, name, price_cents, annual_price_cents) values
  ('00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-b100-000000000001', 'Plano A', 1990, 19900);

insert into public.member_plan_products (id, plan_id, interval, price_cents, abacate_product_id) values
  ('00000000-0000-4000-d100-00000000000a', '00000000-0000-4000-c100-00000000000a', 'month', 1990, 'prod_teste_mensal'),
  ('00000000-0000-4000-d100-00000000000b', '00000000-0000-4000-c100-00000000000a', 'year', 19900, 'prod_teste_anual');

insert into public.memberships (id, area_id, plan_id, user_id, status, active_until, source) values
  ('00000000-0000-4000-e100-000000000002', '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-a100-000000000002', 'ativa', now() + interval '30 days', 'subscription'),
  ('00000000-0000-4000-e100-000000000003', '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-a100-000000000003', 'inadimplente', now() + interval '3 days', 'subscription'),
  ('00000000-0000-4000-e100-000000000004', '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-a100-000000000004', 'inadimplente', now() - interval '1 day', 'subscription');

insert into public.member_subscriptions
  (id, membership_id, area_id, plan_id, product_id, user_id, creator_id, interval, amount_cents, status, abacate_checkout_id, abacate_subscription_id)
values
  ('00000000-0000-4000-f100-000000000002', '00000000-0000-4000-e100-000000000002', '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-d100-00000000000a', '00000000-0000-4000-a100-000000000002', '00000000-0000-4000-a100-000000000001', 'month', 1990, 'ativa', 'bill_teste_2', 'subs_teste_2'),
  ('00000000-0000-4000-f100-000000000003', '00000000-0000-4000-e100-000000000003', '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-d100-00000000000a', '00000000-0000-4000-a100-000000000003', '00000000-0000-4000-a100-000000000001', 'month', 1990, 'inadimplente', 'bill_teste_3', 'subs_teste_3');

insert into public.membership_charges
  (subscription_id, membership_id, area_id, creator_id, user_id, abacate_payment_id, payment_method, amount_cents, gateway_fee_cents, platform_fee_cents, creator_net_cents, paid_at, funds_available_at)
values
  ('00000000-0000-4000-f100-000000000002', '00000000-0000-4000-e100-000000000002', '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000001', '00000000-0000-4000-a100-000000000002', 'card_teste_1', 'card', 1990, 130, 199, 1661, now(), now() + interval '30 days');

insert into public.payment_webhook_events (id, event) values ('log_teste_1', 'subscription.completed');

-- ── CHECKs e triggers ───────────────────────────────────────────────────────

do $$
begin
  -- Preço anual fora de 10× a 12× a mensalidade.
  begin
    update public.member_plans set annual_price_cents = 19000 where id = '00000000-0000-4000-c100-00000000000a';
    assert false, 'anual abaixo de 10 mensalidades deveria falhar';
  exception when check_violation then null;
  end;
  begin
    update public.member_plans set annual_price_cents = 24000 where id = '00000000-0000-4000-c100-00000000000a';
    assert false, 'anual acima de 12 mensalidades deveria falhar';
  exception when check_violation then null;
  end;

  -- Um produto vigente por plano e intervalo.
  begin
    insert into public.member_plan_products (plan_id, interval, price_cents, abacate_product_id)
    values ('00000000-0000-4000-c100-00000000000a', 'month', 2490, 'prod_teste_mensal_2');
    assert false, 'dois produtos vigentes no mesmo plano e intervalo deveria falhar';
  exception when unique_violation then null;
  end;

  -- Status e origem novos da membership.
  begin
    update public.memberships set status = 'suspensa' where id = '00000000-0000-4000-e100-000000000002';
    assert false, 'status desconhecido deveria falhar';
  exception when check_violation then null;
  end;
  begin
    update public.memberships set source = 'presente' where id = '00000000-0000-4000-e100-000000000002';
    assert false, 'origem desconhecida deveria falhar';
  exception when check_violation then null;
  end;

  -- Uma assinatura viva por pessoa e área.
  begin
    insert into public.member_subscriptions (area_id, plan_id, product_id, user_id, creator_id, interval, amount_cents)
    values ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-d100-00000000000a', '00000000-0000-4000-a100-000000000002', '00000000-0000-4000-a100-000000000001', 'month', 1990);
    assert false, 'segunda assinatura viva deveria falhar';
  exception when unique_violation then null;
  end;

  -- O criador não assina a própria área.
  begin
    insert into public.member_subscriptions (area_id, plan_id, product_id, user_id, creator_id, interval, amount_cents)
    values ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-d100-00000000000a', '00000000-0000-4000-a100-000000000001', '00000000-0000-4000-a100-000000000001', 'month', 1990);
    assert false, 'o criador não pode assinar a própria área';
  exception when check_violation then null;
  end;

  -- O criador da assinatura tem que ser o dono da área.
  begin
    insert into public.member_subscriptions (area_id, plan_id, product_id, user_id, creator_id, interval, amount_cents)
    values ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-d100-00000000000a', '00000000-0000-4000-a100-000000000005', '00000000-0000-4000-a100-000000000004', 'month', 1990);
    assert false, 'criador errado deveria falhar';
  exception when raise_exception then null;
  end;

  -- Produto de outro intervalo.
  begin
    insert into public.member_subscriptions (area_id, plan_id, product_id, user_id, creator_id, interval, amount_cents)
    values ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-d100-00000000000b', '00000000-0000-4000-a100-000000000005', '00000000-0000-4000-a100-000000000001', 'month', 1990);
    assert false, 'produto anual numa assinatura mensal deveria falhar';
  exception when raise_exception then null;
  end;

  -- Ativa sem a assinatura do provedor.
  begin
    insert into public.member_subscriptions (area_id, plan_id, product_id, user_id, creator_id, interval, amount_cents, status)
    values ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-d100-00000000000a', '00000000-0000-4000-a100-000000000005', '00000000-0000-4000-a100-000000000001', 'month', 1990, 'ativa');
    assert false, 'ativa sem abacate_subscription_id deveria falhar';
  exception when check_violation then null;
  end;

  -- Cancelada sem data/autor.
  begin
    update public.member_subscriptions set status = 'cancelada' where id = '00000000-0000-4000-f100-000000000002';
    assert false, 'cancelada sem canceled_at/canceled_by deveria falhar';
  exception when check_violation then null;
  end;

  -- Cobrança: a soma tem que fechar.
  begin
    insert into public.membership_charges (subscription_id, area_id, creator_id, user_id, abacate_payment_id, payment_method, amount_cents, gateway_fee_cents, platform_fee_cents, creator_net_cents, paid_at, funds_available_at)
    values ('00000000-0000-4000-f100-000000000002', '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000001', '00000000-0000-4000-a100-000000000002', 'card_teste_2', 'card', 1990, 130, 199, 1700, now(), now() + interval '30 days');
    assert false, 'parte do criador que não fecha a conta deveria falhar';
  exception when check_violation then null;
  end;

  -- Cobrança: o mesmo pagamento duas vezes.
  begin
    insert into public.membership_charges (subscription_id, area_id, creator_id, user_id, abacate_payment_id, payment_method, amount_cents, gateway_fee_cents, platform_fee_cents, creator_net_cents, paid_at, funds_available_at)
    values ('00000000-0000-4000-f100-000000000002', '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000001', '00000000-0000-4000-a100-000000000002', 'card_teste_1', 'card', 1990, 130, 199, 1661, now(), now() + interval '30 days');
    assert false, 'abacate_payment_id repetido deveria falhar';
  exception when unique_violation then null;
  end;

  -- Cobrança: membro diferente do da assinatura.
  begin
    insert into public.membership_charges (subscription_id, area_id, creator_id, user_id, abacate_payment_id, payment_method, amount_cents, gateway_fee_cents, platform_fee_cents, creator_net_cents, paid_at, funds_available_at)
    values ('00000000-0000-4000-f100-000000000002', '00000000-0000-4000-b100-000000000001', '00000000-0000-4000-a100-000000000001', '00000000-0000-4000-a100-000000000005', 'card_teste_3', 'card', 1990, 130, 199, 1661, now(), now() + interval '30 days');
    assert false, 'cobrança de outro membro deveria falhar';
  exception when raise_exception then null;
  end;

  -- Cobrança: estornada sem data.
  begin
    update public.membership_charges set status = 'refunded' where abacate_payment_id = 'card_teste_1';
    assert false, 'refunded sem refunded_at deveria falhar';
  exception when check_violation then null;
  end;
  begin
    update public.membership_charges set transfer_status = 'sent' where abacate_payment_id = 'card_teste_1';
    assert false, 'sent sem transferência deveria falhar';
  exception when check_violation then null;
  end;

  -- Notificações novas.
  -- Assinatura sempre com prazo; inadimplente só por assinatura.
  begin
    update public.memberships set active_until = null where id = '00000000-0000-4000-e100-000000000002';
    assert false, 'membership de assinatura sem prazo deveria falhar';
  exception when check_violation then null;
  end;
  begin
    insert into public.memberships (area_id, plan_id, user_id, status, source)
    values ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-a100-000000000005', 'inadimplente', 'manual');
    assert false, 'inadimplente manual deveria falhar';
  exception when check_violation then null;
  end;

  -- Caixa de webhooks: reserva atômica.
  assert (select claimed from public.claim_payment_webhook_event('log_teste_2', 'subscription.renewed', '{"id":"log_teste_2"}'::jsonb)), 'claim: evento novo é reservado';
  assert not (select claimed from public.claim_payment_webhook_event('log_teste_2', 'subscription.renewed', null)), 'claim: segunda entrega simultânea não reserva';
  assert not (select already_processed from public.claim_payment_webhook_event('log_teste_2', 'subscription.renewed', null)), 'claim: ainda não processado';
  assert (select attempts from public.payment_webhook_events where id = 'log_teste_2') = 1, 'claim: conta 1 tentativa';
  assert (select payload->>'id' from public.payment_webhook_events where id = 'log_teste_2') = 'log_teste_2', 'claim: guarda o payload';
  perform public.claim_payment_webhook_event('log_teste_1', 'subscription.completed', '{"id":"log_teste_1"}'::jsonb);
  assert (select payload->>'id' from public.payment_webhook_events where id = 'log_teste_1') = 'log_teste_1', 'claim: preenche payload vazio';
  update public.payment_webhook_events set processing_started_at = null where id = 'log_teste_2';
  assert (select claimed from public.claim_payment_webhook_event('log_teste_2', 'subscription.renewed', null)), 'claim: depois de liberar (falha), reserva de novo';
  assert (select attempts from public.payment_webhook_events where id = 'log_teste_2') = 2, 'claim: conta a nova tentativa';
  update public.payment_webhook_events set processing_started_at = now() - interval '10 minutes' where id = 'log_teste_2';
  assert (select claimed from public.claim_payment_webhook_event('log_teste_2', 'subscription.renewed', null)), 'claim: reserva vencida pode ser retomada';
  update public.payment_webhook_events set processed_at = now(), processing_started_at = null where id = 'log_teste_2';
  assert (select already_processed and not claimed from public.claim_payment_webhook_event('log_teste_2', 'subscription.renewed', null)), 'claim: processado vira duplicado';

  insert into public.notifications (user_id, type, title, body, href)
  values ('00000000-0000-4000-a100-000000000002', 'membership_payment_failed', 'Teste', 'Teste', '/my-memberships');

  -- Destinatários de evento incluem o inadimplente no prazo, não o vencido.
  assert exists (
    select 1 from private.event_recipients('00000000-0000-4000-b100-000000000001', null, false)
    where user_id = '00000000-0000-4000-a100-000000000003'
  ), 'event_recipients: inadimplente no prazo recebe';
  assert not exists (
    select 1 from private.event_recipients('00000000-0000-4000-b100-000000000001', null, false)
    where user_id = '00000000-0000-4000-a100-000000000004'
  ), 'event_recipients: inadimplente vencido não recebe';
  assert private.user_has_membership_access('00000000-0000-4000-a100-000000000003', '00000000-0000-4000-b100-000000000001'),
    'user_has_membership_access: inadimplente no prazo';
end $$;

-- ── Assinante ───────────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000002","role":"authenticated"}', true);

do $$
begin
  assert private.has_membership_access('00000000-0000-4000-b100-000000000001'), 'assinante: acesso à área';
  assert (select count(*) from public.member_subscriptions) = 1, 'assinante: vê só a própria assinatura';
  assert (select count(*) from public.membership_charges) = 1, 'assinante: vê a própria cobrança';
  assert (select amount_cents from public.membership_charges) = 1990, 'assinante: lê as colunas liberadas da cobrança';
  assert (select annual_price_cents from public.member_plans where id = '00000000-0000-4000-c100-00000000000a') = 19900,
    'assinante: vê o preço anual do plano';
  assert (select amount_cents from public.member_subscriptions) = 1990, 'assinante: lê as colunas liberadas';
  assert (select count(card_last_four) from public.member_subscriptions) = 0, 'assinante: lê o próprio cartão (vazio no teste)';
end $$;

do $$ begin
  perform 1 from public.member_plan_products;
  assert false, 'assinante: não lê os produtos da AbacatePay';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform 1 from public.payment_webhook_events;
  assert false, 'assinante: não lê a caixa de webhooks';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform abacate_customer_id from public.member_subscriptions;
  assert false, 'assinante: não lê o cliente da AbacatePay';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform transfer_error from public.membership_charges;
  assert false, 'assinante: não lê o repasse do criador (erro)';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform abacate_transfer_id from public.membership_charges;
  assert false, 'assinante: não lê o repasse do criador (transferência)';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.claim_payment_webhook_event('log_x', 'x', null);
  assert false, 'assinante: não chama a reserva de webhooks';
exception when insufficient_privilege then null;
end $$;

do $$
begin
  insert into public.member_subscriptions (area_id, plan_id, product_id, user_id, creator_id, interval, amount_cents)
  values ('00000000-0000-4000-b100-000000000001', '00000000-0000-4000-c100-00000000000a', '00000000-0000-4000-d100-00000000000b', '00000000-0000-4000-a100-000000000002', '00000000-0000-4000-a100-000000000001', 'year', 100);
  assert false, 'assinante: browser não cria assinatura';
-- Sem grant de INSERT para o browser, o Postgres recusa antes do gatilho
-- (insufficient_privilege). O gatilho, se rodasse, também recusaria.
exception when insufficient_privilege or raise_exception then null;
end $$;

do $$ begin
  update public.member_subscriptions set amount_cents = 1 where id = '00000000-0000-4000-f100-000000000002';
  assert false, 'assinante: não muda o valor da assinatura';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  update public.membership_charges set creator_net_cents = 0, platform_fee_cents = 1861 where abacate_payment_id = 'card_teste_1';
  assert false, 'assinante: não mexe na cobrança';
exception when insufficient_privilege then null;
end $$;
do $$
declare
  changed integer;
begin
  update public.memberships set status = 'ativa', active_until = now() + interval '10 years'
  where id = '00000000-0000-4000-e100-000000000002';
  get diagnostics changed = row_count;
  assert changed = 0, 'assinante: não estende o próprio acesso';
end $$;

reset role;

-- ── Inadimplente no prazo e vencido ─────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000003","role":"authenticated"}', true);
do $$ begin
  assert private.has_membership_access('00000000-0000-4000-b100-000000000001'), 'inadimplente no prazo: acesso';
  assert (select count(*) from public.member_subscriptions) = 1, 'inadimplente: vê a própria assinatura';
  assert (select count(*) from public.membership_charges) = 0, 'inadimplente: não vê cobrança de outro';
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000004","role":"authenticated"}', true);
do $$ begin
  assert not private.has_membership_access('00000000-0000-4000-b100-000000000001'), 'inadimplente vencido: sem acesso';
end $$;
reset role;

-- ── Criador ─────────────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000001","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.member_subscriptions) = 0, 'criador: não lê as assinaturas (cartão e checkout dos membros)';
  assert (select count(*) from public.membership_charges) = 1, 'criador: vê as cobranças da área';
end $$;
do $$ begin
  update public.membership_charges set transfer_status = 'sent' where abacate_payment_id = 'card_teste_1';
  assert false, 'criador: não marca o próprio repasse';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  update public.member_areas set status = 'draft' where id = '00000000-0000-4000-b100-000000000001';
  assert false, 'criador: não tira a área do ar pelo banco (só pela rota, que cancela as assinaturas)';
exception when insufficient_privilege then null;
end $$;
do $$
declare
  changed integer;
begin
  update public.member_areas set name = 'Clube renomeado' where id = '00000000-0000-4000-b100-000000000001';
  get diagnostics changed = row_count;
  assert changed = 1, 'criador: ainda edita o nome da área';
end $$;
reset role;

-- ── Estranho ────────────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a100-000000000005","role":"authenticated"}', true);
do $$ begin
  assert not private.has_membership_access('00000000-0000-4000-b100-000000000001'), 'estranho: sem acesso';
  assert (select count(*) from public.member_subscriptions) = 0, 'estranho: não vê assinaturas';
  assert (select count(*) from public.membership_charges) = 0, 'estranho: não vê cobranças';
end $$;
reset role;

-- ── Anônimo ─────────────────────────────────────────────────────────────────

set local role anon;
do $$ begin
  perform 1 from public.member_subscriptions;
  assert false, 'anônimo: não lê assinaturas';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform 1 from public.membership_charges;
  assert false, 'anônimo: não lê cobranças';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform 1 from public.payment_webhook_events;
  assert false, 'anônimo: não lê webhooks';
exception when insufficient_privilege then null;
end $$;
reset role;

-- ── Publicar exige os dados para receber ────────────────────────────────────

insert into auth.users (id, email) values ('00000000-0000-4000-a900-000000000001', 'semdados@teste.vippin');
insert into public.profiles (id, email, role, creator_name, slug)
values ('00000000-0000-4000-a900-000000000001', 'semdados@teste.vippin', 'creator', 'Sem Dados', 'semdadosteste');
insert into public.member_areas (id, creator_id, name, status)
values ('00000000-0000-4000-b900-000000000001', '00000000-0000-4000-a900-000000000001', 'Área sem dados', 'draft');
do $$ begin
  update public.member_areas set status = 'active' where id = '00000000-0000-4000-b900-000000000001';
  assert false, 'publicar sem nome, nascimento e PIX deveria falhar (mesmo pelo servidor)';
exception when check_violation then null;
end $$;

-- ── Exclusão em cascata ─────────────────────────────────────────────────────
-- Apagar o criador apaga a área, planos, produtos, assinaturas e cobranças
-- (o gatilho não barra a `membership_id` virando nula no meio do cascade).

do $$ begin
  delete from auth.users where id = '00000000-0000-4000-a100-000000000001';
  assert not exists (select 1 from public.member_areas where id = '00000000-0000-4000-b100-000000000001'), 'cascade: área';
  assert not exists (select 1 from public.member_plan_products where plan_id = '00000000-0000-4000-c100-00000000000a'), 'cascade: produtos';
  assert not exists (select 1 from public.member_subscriptions where area_id = '00000000-0000-4000-b100-000000000001'), 'cascade: assinaturas';
  assert not exists (select 1 from public.membership_charges where area_id = '00000000-0000-4000-b100-000000000001'), 'cascade: cobranças';
end $$;

select 'member subscriptions RLS: ok' as result;

rollback;
