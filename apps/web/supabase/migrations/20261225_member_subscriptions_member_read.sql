-- Leitura das assinaturas só pelo próprio membro (issue #25, PR 7).
--
-- A policy também liberava a linha para o criador da área, e com ela a
-- bandeira e o final do cartão e o link do checkout de cada assinante. Nenhuma
-- tela do criador lê esta tabela pelo browser (o painel de membros vem do
-- servidor), então o criador sai da policy. As cobranças
-- (`membership_charges`) continuam visíveis para ele: não têm dado de cartão.

drop policy if exists "Member subscriptions readable by member or area owner" on public.member_subscriptions;
drop policy if exists "Member subscriptions readable by member" on public.member_subscriptions;
create policy "Member subscriptions readable by member"
  on public.member_subscriptions for select
  to authenticated
  using (user_id = (select auth.uid()));
