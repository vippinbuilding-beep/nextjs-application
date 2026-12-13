-- Status da área de membros só pelo servidor (issue #25, PR 7).
--
-- Tirar a área do ar precisa cancelar as assinaturas na AbacatePay (senão os
-- membros seguem cobrados sem acesso), e isso só a rota
-- `PATCH /api/member-area/status` faz. A policy de update do criador
-- continua valendo para nome, descrição e regras; o status, pelo browser,
-- não muda mais: nem por update, nem criando a área já publicada.

create or replace function public.enforce_member_area_status_server_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and new.status <> 'draft' then
      raise exception 'A área começa em rascunho; publique pelo painel.' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and new.status is distinct from old.status then
      raise exception 'Publicar ou tirar a área do ar só pelo painel.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists member_areas_status_server_only on public.member_areas;
create trigger member_areas_status_server_only
  before insert or update on public.member_areas
  for each row
  execute function public.enforce_member_area_status_server_only();
