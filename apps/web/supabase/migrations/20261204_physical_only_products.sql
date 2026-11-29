-- Produtos digitais (aula única e documento) deixam de existir: a Vippin vende
-- só produtos físicos (além do "Me pergunte", que não é produto).
--
-- Os produtos digitais que já existem eram só de teste. Eles são cancelados,
-- não apagados: somem da vitrine, mas pedidos, acessos e o histórico
-- financeiro continuam intactos. Os arquivos no Storage também ficam.

update public.products
  set status = 'cancelled'
  where type in ('single_lesson', 'document')
    and status <> 'cancelled';

-- Linhas antigas ficam fora da validação (`not valid`); qualquer produto novo
-- ou alterado precisa ser físico.
alter table public.products
  drop constraint if exists products_type_valid;
alter table public.products
  add constraint products_type_valid
  check (type = 'physical') not valid;

-- Abas do perfil público: "Aulas" e "Vips" viram uma só, "Produtos".
alter table public.profiles
  drop constraint if exists profiles_profile_default_tab_valid;

update public.profiles
  set profile_default_tab = 'products'
  where profile_default_tab in ('lessons', 'documents');

alter table public.profiles
  add constraint profiles_profile_default_tab_valid
  check (
    profile_default_tab is null
    or profile_default_tab in ('links', 'products')
  );
