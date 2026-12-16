-- Publicar a área de membros exige os dados para receber (issue #25, PR 7).
--
-- Com as assinaturas, a área publicada vende: sem nome legal, nascimento e
-- chave PIX o checkout é recusado e o criador não fica sabendo. Mesma regra
-- de produtos e "Me pergunte" (`creator_has_payout_details`): o banco barra
-- a publicação; a rota e o painel só antecipam a mensagem.

create or replace function public.require_payout_details_for_member_areas()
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

revoke all on function public.require_payout_details_for_member_areas() from public, anon, authenticated;

drop trigger if exists member_areas_require_payout_details on public.member_areas;
create trigger member_areas_require_payout_details
  before insert or update of status on public.member_areas
  for each row
  execute function public.require_payout_details_for_member_areas();
