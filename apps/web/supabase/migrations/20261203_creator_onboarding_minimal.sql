-- Onboarding do criador em uma tela: para concluir, basta o nome público e o
-- link (slug). Nome legal, data de nascimento e chave PIX passam a ser
-- preenchidos depois, no perfil; o servidor os exige na hora de vender
-- (publicar produto, ligar o "Me pergunte") e de sacar.
--
-- Os CHECKs de formato continuam valendo quando o campo é preenchido
-- (profiles_birth_date_format, profiles_birth_date_min_age, tamanho do PIX).

alter table public.profiles
  drop constraint if exists profiles_creator_onboarding;
alter table public.profiles
  add constraint profiles_creator_onboarding
  check (
    role <> 'creator'
    or coalesce(onboarding_completed, false) = false
    or (creator_name is not null and slug is not null)
  ) not valid;

-- Vender exige os dados para receber. Esses dados não são mais pedidos no
-- onboarding, então o banco garante que ninguém publica produto nem liga o
-- "Me pergunte" sem nome legal, data de nascimento (idade mínima, pelo CHECK
-- profiles_birth_date_min_age) e chave PIX. A UI só antecipa a mensagem.

create or replace function public.creator_has_payout_details(p_creator_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_creator_id
      and nullif(btrim(p.name), '') is not null
      and p.birth_date is not null
      and nullif(btrim(p.pix_key), '') is not null
  );
$$;

revoke all on function public.creator_has_payout_details(uuid) from public, anon, authenticated;

create or replace function public.require_payout_details_for_products()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'active'
     and (tg_op = 'INSERT' or old.status <> 'active')
     and not public.creator_has_payout_details(new.creator_id) then
    raise exception 'Complete seus dados para receber (nome, data de nascimento e chave PIX) antes de publicar.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke all on function public.require_payout_details_for_products() from public, anon, authenticated;

drop trigger if exists products_require_payout_details on public.products;
create trigger products_require_payout_details
  before insert or update of status on public.products
  for each row execute function public.require_payout_details_for_products();

-- "Me pergunte" ligado também é venda.
alter table public.profiles
  drop constraint if exists profiles_ask_me_requires_payout;
alter table public.profiles
  add constraint profiles_ask_me_requires_payout
  check (
    coalesce(ask_me_enabled, false) = false
    or (
      nullif(btrim(name), '') is not null
      and birth_date is not null
      and nullif(btrim(pix_key), '') is not null
    )
  ) not valid;

notify pgrst, 'reload schema';
