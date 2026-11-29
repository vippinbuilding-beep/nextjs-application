-- Vitrine personalizada por criador + estreia dos produtos físicos com a loja
-- da Kelin Vaz (livro "Uma vida que faz sentido").
--
-- 1. `profiles.storefront_theme`: quando preenchido, /@<slug> e
--    /@<slug>/<produto> usam o template próprio do criador em vez do layout
--    padrão (ver apps/web/src/components/storefronts). Só valores conhecidos
--    pelo código passam no CHECK.
-- 2. Ativa o tema `kelin-vaz` no perfil de kelin.s.vaz@gmail.com e cadastra o
--    livro físico. Se o perfil não existir neste ambiente (local, preview), a
--    migration só avisa e segue.
--
-- Embalagem: o livro mede 21,2 × 14,1 × 0,6 cm e pesa 110 g. As colunas são
-- inteiras (cm), então as medidas foram arredondadas para cima: 22 × 15 × 1.
-- Estoque começa em 0 (produto aparece como esgotado) até a autora informar a
-- quantidade real no painel do produto.
--
-- Pré-requisitos do cadastro do livro: o perfil dela precisa ter nome legal,
-- data de nascimento e chave PIX (trigger products_require_payout_details) e
-- ela precisa ter aceitado os Termos do vendedor (require_seller_terms_for_physical).
-- Sem isso a migration liga só o tema e avisa; depois, rode o bloco
-- `do $$ … $$` de novo (é idempotente).

alter table public.profiles
  add column if not exists storefront_theme text;

alter table public.profiles
  drop constraint if exists profiles_storefront_theme_valid;
alter table public.profiles
  add constraint profiles_storefront_theme_valid
  check (storefront_theme is null or storefront_theme in ('kelin-vaz'));

create or replace view public.public_profiles
with (security_invoker = true)
as
  select
    id,
    creator_name,
    name,
    slug,
    socials,
    avatar_path,
    avatar_url,
    ask_me_enabled,
    ask_me_price_cents,
    bio,
    profile_default_tab,
    visit_count,
    storefront_theme
  from public.profiles
  where slug is not null;

grant select on public.public_profiles to anon, authenticated;
grant select (storefront_theme) on public.profiles to anon, authenticated;

do $$
declare
  v_creator_id uuid;
begin
  select p.id
    into v_creator_id
    from public.profiles p
    left join auth.users u on u.id = p.id
   where lower(coalesce(p.email, u.email)) = 'kelin.s.vaz@gmail.com'
   limit 1;

  if v_creator_id is null then
    raise notice 'kelin-vaz: perfil de kelin.s.vaz@gmail.com não encontrado; nada a popular.';
    return;
  end if;

  -- Constraints `not valid` de profiles (ex.: profiles_ask_me_requires_payout)
  -- ainda valem em todo UPDATE da linha: se o perfil dela violar alguma, só
  -- avisa em vez de derrubar o push inteiro.
  begin
    update public.profiles
       set storefront_theme = 'kelin-vaz'
     where id = v_creator_id;
  exception when check_violation then
    raise notice 'kelin-vaz: não deu para ligar o tema (%): ajuste o perfil e rode de novo.', sqlerrm;
  end;

  -- O trigger products_require_payout_details (20261203) recusa produto de quem
  -- ainda não tem nome legal, data de nascimento e chave PIX.
  if not public.creator_has_payout_details(v_creator_id) then
    raise notice 'kelin-vaz: perfil sem dados para receber (nome, nascimento, chave PIX); livro não cadastrado.';
    return;
  end if;

  -- O trigger require_seller_terms_for_physical (20261129) recusa produto
  -- físico ativo de quem não aceitou a versão atual dos Termos do vendedor.
  -- O aceite é dela (registro legal), então aqui só esperamos por ele.
  if not exists (
    select 1 from public.seller_terms_acceptances sta
     where sta.user_id = v_creator_id
       and sta.terms_version = public.current_seller_terms_version()
  ) then
    raise notice 'kelin-vaz: Termos do vendedor ainda não aceitos; livro não cadastrado.';
    return;
  end if;

  insert into public.products (
    creator_id, type, title, description, price_cents, slug, status,
    weight_grams, length_cm, width_cm, height_cm, stock, shipping_mode
  )
  values (
    v_creator_id,
    'physical',
    'Uma vida que faz sentido',
    'Você já se sentiu como se a sua vida estivesse fora de controle, sem equilíbrio ou propósito?' || E'\n\n' ||
    'Equilíbrio, propósito e leveza no caminho.',
    5700,
    'uma-vida-que-faz-sentido',
    'active',
    110, 22, 15, 1,
    0,
    'buyer_pays'
  )
  on conflict (creator_id, slug) do update
     set type          = excluded.type,
         price_cents   = excluded.price_cents,
         weight_grams  = excluded.weight_grams,
         length_cm     = excluded.length_cm,
         width_cm      = excluded.width_cm,
         height_cm     = excluded.height_cm,
         shipping_mode = excluded.shipping_mode;
end;
$$;

notify pgrst, 'reload schema';
