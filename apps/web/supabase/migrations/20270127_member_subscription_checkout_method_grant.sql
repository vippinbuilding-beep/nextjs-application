-- "Minhas assinaturas" lê o método (cartão ou Pix Automático) pelo navegador.
-- A RLS continua decidindo as linhas; aqui só a coluna fica legível.
grant select (checkout_method) on public.member_subscriptions to authenticated;

notify pgrst, 'reload schema';
