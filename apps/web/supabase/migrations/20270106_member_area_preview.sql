-- Preview pública da área de membros (página de apresentação).
--
-- Visitante (anon) e quem ainda não é membro não leem `community_channels`
-- nem `events` (a RLS exige acesso de membro). A apresentação precisa mostrar
-- os canais e os próximos eventos, então lê por esta função SECURITY DEFINER,
-- no padrão de `get_public_seller_info`: as tabelas seguem fechadas e a função
-- devolve só os campos liberados.
--
-- Liberado: canal (nome, descrição, quem publica, nomes dos planos) e evento
-- (id, título, início, duração, se tem capa, nomes dos planos). Nunca posts,
-- descrição do evento, caminho da capa nem o link do Meet.
--
-- Área em rascunho (ou inexistente) devolve `null`, a não ser para o dono.
-- Eventos: só agendados que ainda não acabaram, por ordem de início, até 3.
-- `planNames` vazio = todos os planos. Plano arquivado continua nomeado: sem
-- ele, um canal restrito só a planos arquivados pareceria aberto a todos.

create or replace function public.get_member_area_preview(p_area_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  area_status text;
  area_creator_id uuid;
begin
  select a.status, a.creator_id
    into area_status, area_creator_id
  from public.member_areas a
  where a.id = p_area_id;

  if not found then
    return null;
  end if;

  if area_status <> 'active'
     and area_creator_id is distinct from (select auth.uid()) then
    return null;
  end if;

  return jsonb_build_object(
    'channels',
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'name', c.name,
          'description', c.description,
          'postPolicy', c.post_policy,
          'planNames', coalesce((
            select jsonb_agg(mp.name order by mp.sort_order, mp.created_at)
            from public.member_plans mp
            where mp.area_id = c.area_id
              and mp.id = any (c.plan_ids)
          ), '[]'::jsonb)
        )
        order by c.position, c.created_at
      )
      from public.community_channels c
      where c.area_id = p_area_id
    ), '[]'::jsonb),
    'events',
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', e.id,
          'title', e.title,
          'startsAt', e.starts_at,
          'durationMinutes', e.duration_minutes,
          'hasCover', e.cover_path is not null,
          'planNames', coalesce((
            select jsonb_agg(mp.name order by mp.sort_order, mp.created_at)
            from public.member_plans mp
            where mp.area_id = e.area_id
              and mp.id = any (e.plan_ids)
          ), '[]'::jsonb)
        )
        order by e.starts_at, e.id
      )
      from (
        select ev.id, ev.area_id, ev.title, ev.starts_at, ev.duration_minutes,
               ev.cover_path, ev.plan_ids
        from public.events ev
        where ev.area_id = p_area_id
          and ev.status = 'scheduled'
          and ev.starts_at + ev.duration_minutes * interval '1 minute' > now()
        order by ev.starts_at, ev.id
        limit 3
      ) as e
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_member_area_preview(uuid) from public;
grant execute on function public.get_member_area_preview(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
