-- Cobrança dos planos da área de membros (issue #25, PR 7: assinatura com
-- cartão pelas assinaturas nativas da AbacatePay).
--
-- 1. `member_plans.annual_price_cents`: preço do plano anual (opcional). Nulo
--    = o criador não oferece o anual. Fica entre 10× e 12× a mensalidade
--    (desconto de até 2 meses, decisão D10 do plano 07).
-- 2. `member_plan_products`: o produto com ciclo que representa cada plano na
--    AbacatePay. A AbacatePay não atualiza preço de produto, então preço novo
--    = produto novo. O antigo **não é apagado** lá (quem já assina continua
--    ligado a ele, D15); aqui ele só ganha `archived_at`. Um produto vigente
--    por plano e intervalo. Só a service role lê e escreve.

alter table public.member_plans
  add column if not exists annual_price_cents integer;

alter table public.member_plans
  drop constraint if exists member_plans_annual_price_range;
alter table public.member_plans
  add constraint member_plans_annual_price_range
  check (
    annual_price_cents is null
    or annual_price_cents between price_cents * 10 and price_cents * 12
  );

create table if not exists public.member_plan_products (
  id                 uuid        primary key default gen_random_uuid(),
  plan_id            uuid        not null references public.member_plans (id) on delete cascade,
  interval           text        not null,
  price_cents        integer     not null,
  abacate_product_id text        not null unique,
  created_at         timestamptz not null default now(),
  archived_at        timestamptz
);

alter table public.member_plan_products
  drop constraint if exists member_plan_products_interval_valid;
alter table public.member_plan_products
  add constraint member_plan_products_interval_valid
  check (interval in ('month', 'year'));

alter table public.member_plan_products
  drop constraint if exists member_plan_products_price_positive;
alter table public.member_plan_products
  add constraint member_plan_products_price_positive
  check (price_cents > 0);

create unique index if not exists member_plan_products_current_idx
  on public.member_plan_products (plan_id, interval)
  where archived_at is null;

-- Só a service role (Route Handlers) lê e escreve: sem policies e sem grant
-- para anon/authenticated (projetos novos do Supabase não dão grant padrão;
-- os antigos dão, por isso o revoke explícito).
revoke all on public.member_plan_products from anon, authenticated;
grant all on public.member_plan_products to service_role;
alter table public.member_plan_products enable row level security;

notify pgrst, 'reload schema';
