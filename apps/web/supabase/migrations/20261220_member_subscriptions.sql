-- Assinaturas da área de membros (issue #25, PR 7).
--
-- A AbacatePay cobra, guarda o cartão e tenta de novo quando falha; a Vippin
-- reage aos webhooks `subscription.*` e mantém a `membership` em dia. Toda
-- escrita é pelo servidor (service role): nada aqui tem policy de escrita.
--
-- 1. `memberships`: `source` ganha `subscription`; `status` ganha
--    `inadimplente` (a cobrança falhou e a AbacatePay ainda está tentando: o
--    acesso continua até `active_until`).
-- 2. `member_subscriptions`: uma linha por tentativa de assinar. O `id` vai
--    como `externalId` do checkout (`bill_`); repetir o mesmo `externalId`
--    devolve o mesmo checkout, então um retry não duplica. A assinatura
--    (`subs_`) só existe depois do 1º pagamento.
-- 3. `membership_charges`: uma linha por ciclo pago, chave
--    `abacate_payment_id` (`card_...` / `pix_char_...`), com taxa e parte do
--    criador para o saque. Entra no saldo em `funds_available_at`.
-- 4. `payment_webhook_events`: caixa de entrada dos webhooks da AbacatePay,
--    com o payload (para reprocessar). O mesmo evento (`log_...`) pode chegar
--    de novo; `claim_payment_webhook_event` reserva o evento de forma atômica
--    (uma entrega por vez) e ele só é ignorado depois de processado.
-- 5. As funções que liam `m.status = 'ativa'` passam a aceitar
--    `inadimplente` também.

-- ── 1. memberships ──────────────────────────────────────────────────────────

alter table public.memberships
  drop constraint if exists memberships_status_valid;
alter table public.memberships
  add constraint memberships_status_valid
  check (status in ('ativa', 'inadimplente', 'cancelada', 'expirada'));

alter table public.memberships
  drop constraint if exists memberships_source_valid;
alter table public.memberships
  add constraint memberships_source_valid
  check (source in ('manual', 'subscription'));

-- Assinatura sempre tem prazo (sem ele, `has_membership_access` daria acesso
-- para sempre), e só assinatura fica inadimplente.
alter table public.memberships
  drop constraint if exists memberships_subscription_has_deadline;
alter table public.memberships
  add constraint memberships_subscription_has_deadline
  check (source <> 'subscription' or active_until is not null);

alter table public.memberships
  drop constraint if exists memberships_inadimplente_is_subscription;
alter table public.memberships
  add constraint memberships_inadimplente_is_subscription
  check (status <> 'inadimplente' or source = 'subscription');

-- ── 2. member_subscriptions ─────────────────────────────────────────────────

create table if not exists public.member_subscriptions (
  id                      uuid        primary key default gen_random_uuid(),
  membership_id           uuid        references public.memberships (id) on delete set null,
  area_id                 uuid        not null references public.member_areas (id) on delete cascade,
  plan_id                 uuid        not null references public.member_plans (id),
  product_id              uuid        not null references public.member_plan_products (id),
  user_id                 uuid        not null references public.profiles (id) on delete cascade,
  creator_id              uuid        not null references public.profiles (id) on delete cascade,
  interval                text        not null,
  amount_cents            integer     not null,
  status                  text        not null default 'pendente',
  abacate_checkout_id     text        unique,
  abacate_subscription_id text        unique,
  abacate_customer_id     text,
  checkout_url            text,
  checkout_expires_at     timestamptz,
  current_period_end      timestamptz,
  cancel_reason           text,
  canceled_by             text,
  canceled_at             timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

create index if not exists member_subscriptions_user_id_idx
  on public.member_subscriptions (user_id);
create index if not exists member_subscriptions_area_id_idx
  on public.member_subscriptions (area_id);
create index if not exists member_subscriptions_membership_id_idx
  on public.member_subscriptions (membership_id);

-- Uma assinatura viva por pessoa e área.
create unique index if not exists member_subscriptions_one_live_idx
  on public.member_subscriptions (area_id, user_id)
  where status in ('pendente', 'ativa', 'inadimplente');

alter table public.member_subscriptions
  drop constraint if exists member_subscriptions_interval_valid;
alter table public.member_subscriptions
  add constraint member_subscriptions_interval_valid
  check (interval in ('month', 'year'));

alter table public.member_subscriptions
  drop constraint if exists member_subscriptions_amount_positive;
alter table public.member_subscriptions
  add constraint member_subscriptions_amount_positive
  check (amount_cents > 0);

alter table public.member_subscriptions
  drop constraint if exists member_subscriptions_status_valid;
alter table public.member_subscriptions
  add constraint member_subscriptions_status_valid
  check (status in ('pendente', 'ativa', 'inadimplente', 'cancelada', 'expirada'));

alter table public.member_subscriptions
  drop constraint if exists member_subscriptions_canceled_by_valid;
alter table public.member_subscriptions
  add constraint member_subscriptions_canceled_by_valid
  check (canceled_by is null or canceled_by in ('membro', 'criador', 'sistema', 'abacatepay'));

-- Cancelada ⇔ tem data e autor do cancelamento.
alter table public.member_subscriptions
  drop constraint if exists member_subscriptions_canceled_consistency;
alter table public.member_subscriptions
  add constraint member_subscriptions_canceled_consistency
  check (
    (status = 'cancelada') = (canceled_at is not null)
    and (canceled_at is null) = (canceled_by is null)
  );

-- Ativa ou inadimplente só depois que a AbacatePay criou a assinatura.
-- (Não exige `membership_id`: ele vira nulo no `on delete set null` antes do
-- cascade apagar a própria linha, o que quebraria a exclusão de um perfil.)
alter table public.member_subscriptions
  drop constraint if exists member_subscriptions_live_has_provider_id;
alter table public.member_subscriptions
  add constraint member_subscriptions_live_has_provider_id
  check (
    status not in ('ativa', 'inadimplente')
    or abacate_subscription_id is not null
  );

alter table public.member_subscriptions
  drop constraint if exists member_subscriptions_cancel_reason_len;
alter table public.member_subscriptions
  add constraint member_subscriptions_cancel_reason_len
  check (cancel_reason is null or char_length(cancel_reason) <= 500);

create or replace function public.set_member_subscriptions_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists member_subscriptions_set_updated_at on public.member_subscriptions;
create trigger member_subscriptions_set_updated_at
  before update on public.member_subscriptions
  for each row
  execute function public.set_member_subscriptions_updated_at();

-- Plano da área, produto do plano, criador da área, membro ≠ criador, e a
-- membership (quando houver) é da mesma pessoa e área.
create or replace function public.enforce_member_subscription_consistency()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  plan_area_id uuid;
  area_creator_id uuid;
  product_plan_id uuid;
  product_interval text;
  membership_row public.memberships%rowtype;
begin
  -- Só a membership virou nula (`on delete set null` durante um cascade, em
  -- que plano e área podem já ter sido apagados): nada a validar.
  if tg_op = 'UPDATE'
    and new.membership_id is null
    and (new.area_id, new.plan_id, new.product_id, new.user_id, new.creator_id, new.interval)
      is not distinct from
        (old.area_id, old.plan_id, old.product_id, old.user_id, old.creator_id, old.interval) then
    return new;
  end if;

  select area_id into plan_area_id
  from public.member_plans
  where id = new.plan_id;

  if plan_area_id is distinct from new.area_id then
    raise exception 'O plano precisa ser da mesma área de membros.';
  end if;

  select creator_id into area_creator_id
  from public.member_areas
  where id = new.area_id;

  if area_creator_id is distinct from new.creator_id then
    raise exception 'O criador da assinatura precisa ser o dono da área.';
  end if;

  if new.user_id = area_creator_id then
    raise exception 'O criador já tem acesso à própria área.'
      using errcode = 'check_violation',
            constraint = 'member_subscriptions_not_owner';
  end if;

  select plan_id, interval into product_plan_id, product_interval
  from public.member_plan_products
  where id = new.product_id;

  if product_plan_id is distinct from new.plan_id
    or product_interval is distinct from new.interval then
    raise exception 'O produto precisa ser do mesmo plano e intervalo.';
  end if;

  if new.membership_id is not null then
    select * into membership_row
    from public.memberships
    where id = new.membership_id;

    if membership_row.user_id is distinct from new.user_id
      or membership_row.area_id is distinct from new.area_id then
      raise exception 'A membership precisa ser da mesma pessoa e área.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists member_subscriptions_enforce_consistency on public.member_subscriptions;
create trigger member_subscriptions_enforce_consistency
  before insert or update of area_id, plan_id, product_id, user_id, creator_id, interval, membership_id
  on public.member_subscriptions
  for each row
  execute function public.enforce_member_subscription_consistency();

-- Grants explícitos (projetos novos do Supabase não expõem tabelas à API).
-- O browser só lê, e sem o cliente da AbacatePay; a RLS decide as linhas.
revoke all on public.member_subscriptions from anon, authenticated;
grant select (
  id, membership_id, area_id, plan_id, product_id, user_id, creator_id,
  interval, amount_cents, status, abacate_checkout_id, abacate_subscription_id,
  checkout_url, checkout_expires_at, current_period_end, cancel_reason,
  canceled_by, canceled_at, created_at, updated_at
) on public.member_subscriptions to authenticated;
grant all on public.member_subscriptions to service_role;

alter table public.member_subscriptions enable row level security;

drop policy if exists "Member subscriptions readable by member or area owner" on public.member_subscriptions;
create policy "Member subscriptions readable by member or area owner"
  on public.member_subscriptions for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or creator_id = (select auth.uid())
  );

-- ── 3. membership_charges ───────────────────────────────────────────────────

create table if not exists public.membership_charges (
  id                  uuid        primary key default gen_random_uuid(),
  subscription_id     uuid        not null references public.member_subscriptions (id) on delete cascade,
  membership_id       uuid        references public.memberships (id) on delete set null,
  area_id             uuid        not null references public.member_areas (id) on delete cascade,
  creator_id          uuid        not null references public.profiles (id) on delete cascade,
  user_id             uuid        not null references public.profiles (id) on delete cascade,
  abacate_payment_id  text        not null unique,
  payment_method      text        not null,
  amount_cents        integer     not null,
  gateway_fee_cents   integer     not null,
  platform_fee_cents  integer     not null,
  creator_net_cents   integer     not null,
  period_start        timestamptz,
  period_end          timestamptz,
  status              text        not null default 'paid',
  paid_at             timestamptz not null,
  funds_available_at  timestamptz not null,
  dispute_status      text        not null default 'none',
  transfer_status     text        not null default 'pending',
  refunded_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists membership_charges_subscription_id_idx
  on public.membership_charges (subscription_id);
create index if not exists membership_charges_user_id_idx
  on public.membership_charges (user_id);
-- Saque: cobranças do criador que ainda não foram repassadas.
create index if not exists membership_charges_creator_payout_idx
  on public.membership_charges (creator_id, funds_available_at)
  where status = 'paid' and transfer_status in ('pending', 'failed');

alter table public.membership_charges
  drop constraint if exists membership_charges_payment_method_valid;
alter table public.membership_charges
  add constraint membership_charges_payment_method_valid
  check (payment_method in ('card', 'pix'));

alter table public.membership_charges
  drop constraint if exists membership_charges_amounts_valid;
alter table public.membership_charges
  add constraint membership_charges_amounts_valid
  check (
    amount_cents > 0
    and gateway_fee_cents >= 0
    and platform_fee_cents >= 0
    and creator_net_cents >= 0
    and creator_net_cents = amount_cents - gateway_fee_cents - platform_fee_cents
  );

alter table public.membership_charges
  drop constraint if exists membership_charges_period_valid;
alter table public.membership_charges
  add constraint membership_charges_period_valid
  check (period_start is null or period_end is null or period_end > period_start);

alter table public.membership_charges
  drop constraint if exists membership_charges_status_valid;
alter table public.membership_charges
  add constraint membership_charges_status_valid
  check (status in ('paid', 'refunded', 'disputed'));

alter table public.membership_charges
  drop constraint if exists membership_charges_dispute_status_valid;
alter table public.membership_charges
  add constraint membership_charges_dispute_status_valid
  check (dispute_status in ('none', 'open', 'won', 'lost'));

alter table public.membership_charges
  drop constraint if exists membership_charges_transfer_status_valid;
alter table public.membership_charges
  add constraint membership_charges_transfer_status_valid
  check (transfer_status in ('pending', 'held', 'sent', 'refunded', 'failed'));

alter table public.membership_charges
  drop constraint if exists membership_charges_refunded_consistency;
alter table public.membership_charges
  add constraint membership_charges_refunded_consistency
  check ((status = 'refunded') = (refunded_at is not null));

alter table public.membership_charges
  drop constraint if exists membership_charges_funds_after_paid;
alter table public.membership_charges
  add constraint membership_charges_funds_after_paid
  check (funds_available_at >= paid_at);

create or replace function public.set_membership_charges_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists membership_charges_set_updated_at on public.membership_charges;
create trigger membership_charges_set_updated_at
  before update on public.membership_charges
  for each row
  execute function public.set_membership_charges_updated_at();

-- Área, criador e membro iguais aos da assinatura.
create or replace function public.enforce_membership_charge_consistency()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  sub_row public.member_subscriptions%rowtype;
begin
  select * into sub_row
  from public.member_subscriptions
  where id = new.subscription_id;

  if sub_row.area_id is distinct from new.area_id
    or sub_row.creator_id is distinct from new.creator_id
    or sub_row.user_id is distinct from new.user_id then
    raise exception 'A cobrança precisa ser da mesma área, criador e membro da assinatura.';
  end if;

  return new;
end;
$$;

drop trigger if exists membership_charges_enforce_consistency on public.membership_charges;
create trigger membership_charges_enforce_consistency
  before insert or update of subscription_id, area_id, creator_id, user_id
  on public.membership_charges
  for each row
  execute function public.enforce_membership_charge_consistency();

revoke all on public.membership_charges from anon, authenticated;
grant select on public.membership_charges to authenticated;
grant all on public.membership_charges to service_role;

alter table public.membership_charges enable row level security;

drop policy if exists "Membership charges readable by member or area owner" on public.membership_charges;
create policy "Membership charges readable by member or area owner"
  on public.membership_charges for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or creator_id = (select auth.uid())
  );

-- ── 4. payment_webhook_events ───────────────────────────────────────────────

create table if not exists public.payment_webhook_events (
  id                    text        primary key,
  event                 text        not null,
  payload               jsonb,
  received_at           timestamptz not null default now(),
  processing_started_at timestamptz,
  processed_at          timestamptz,
  attempts              integer     not null default 0,
  last_error            text
);

create index if not exists payment_webhook_events_unprocessed_idx
  on public.payment_webhook_events (received_at)
  where processed_at is null;

alter table public.payment_webhook_events
  drop constraint if exists payment_webhook_events_last_error_len;
alter table public.payment_webhook_events
  add constraint payment_webhook_events_last_error_len
  check (last_error is null or char_length(last_error) <= 2000);

-- Só a service role (webhook e cron): sem policies e sem grant para o browser.
revoke all on public.payment_webhook_events from anon, authenticated;
grant all on public.payment_webhook_events to service_role;
alter table public.payment_webhook_events enable row level security;

-- Reserva o evento para processar (uma entrega por vez). Grava na caixa se
-- for novo e marca `processing_started_at` só se ninguém estiver processando
-- (ou se a reserva anterior passou de `p_lease_seconds`, ex.: a função caiu).
-- `claimed`: pode processar. `already_processed`: era repetido. Os dois
-- falsos: outra entrega está processando agora (responder 503 para a
-- AbacatePay reenviar; ela não reenvia 4xx). A reserva precisa durar mais que
-- o `maxDuration` da rota.
create or replace function public.claim_payment_webhook_event(
  p_id text,
  p_event text,
  p_payload jsonb,
  p_lease_seconds integer default 90
)
returns table (claimed boolean, already_processed boolean, attempts integer)
language plpgsql
security invoker
set search_path = public
as $$
#variable_conflict use_column
declare
  v_attempts integer;
  v_processed_at timestamptz;
begin
  insert into public.payment_webhook_events as e (id, event, payload)
  values (p_id, p_event, p_payload)
  on conflict (id) do update
    set payload = excluded.payload
    where e.payload is null;

  update public.payment_webhook_events as e
  set processing_started_at = now(),
      attempts = e.attempts + 1
  where e.id = p_id
    and e.processed_at is null
    and (
      e.processing_started_at is null
      or e.processing_started_at < now() - make_interval(secs => p_lease_seconds)
    )
  returning e.attempts into v_attempts;

  if found then
    return query select true, false, v_attempts;
    return;
  end if;

  select e.processed_at, e.attempts into v_processed_at, v_attempts
  from public.payment_webhook_events as e
  where e.id = p_id;

  return query select false, v_processed_at is not null, v_attempts;
end;
$$;

revoke all on function public.claim_payment_webhook_event(text, text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.claim_payment_webhook_event(text, text, jsonb, integer) to service_role;

-- ── 5. Acesso: `inadimplente` conta como membro ─────────────────────────────
--
-- `has_membership_access`, `user_has_membership_access`, `event_recipients`
-- e o gatilho `community_posts_notify` filtravam `m.status = 'ativa'`. Em vez
-- de copiar os corpos (o gatilho é longo), troca-se só esse filtro na
-- definição atual, e a migration falha se ele não aparecer exatamente uma
-- vez (sinal de que a função mudou e precisa de revisão). Rodar de novo não
-- faz nada (a função já tem o filtro novo).

do $migration$
declare
  fn regprocedure;
  def text;
  old_filter constant text := 'm.status = ''ativa''';
  new_filter constant text := 'm.status in (''ativa'', ''inadimplente'')';
  occurrences integer;
begin
  foreach fn in array array[
    'private.has_membership_access(uuid, uuid[])'::regprocedure,
    'private.user_has_membership_access(uuid, uuid, uuid[])'::regprocedure,
    'private.event_recipients(uuid, uuid[], boolean)'::regprocedure,
    'private.community_posts_notify()'::regprocedure
  ]
  loop
    def := pg_get_functiondef(fn);
    occurrences := (char_length(def) - char_length(replace(def, old_filter, ''))) / char_length(old_filter);
    -- Já trocada (migration rodando de novo): nada a fazer.
    continue when occurrences = 0 and position(new_filter in def) > 0;
    if occurrences <> 1 then
      raise exception 'Esperava 1 filtro de status em %, achei %', fn, occurrences;
    end if;
    execute replace(def, old_filter, new_filter);
  end loop;
end;
$migration$;

notify pgrst, 'reload schema';
