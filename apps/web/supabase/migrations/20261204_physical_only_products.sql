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
