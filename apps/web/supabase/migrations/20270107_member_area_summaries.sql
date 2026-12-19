-- Resumo de "Minhas áreas" (`/my-memberships`).
--
-- Cada cartão mostra "N mensagens novas" e "Próximo evento". Para não fazer
-- uma chamada por área, esta função devolve os dois números para todas as
-- áreas em que o usuário logado tem membership com acesso.
--
-- SECURITY INVOKER: a RLS decide o que conta. As não lidas vêm de
-- `get_channel_unread_counts` (só canais e posts que a pessoa lê, sem as
-- respostas de thread convertidas); o próximo evento é o primeiro agendado,
-- ainda não encerrado, que a RLS de `events` deixa ver (respeita o plano).
-- O acesso reaproveita `private.has_membership_access` (mesma regra de
-- status, prazo e área ativa das policies).

create or replace function public.get_my_member_area_summaries()
returns table (area_id uuid, unread_count integer, next_event_starts_at timestamptz)
language sql
stable
security invoker
set search_path = public
as $$
  select
    m.area_id,
    coalesce((
      select sum(u.unread_count)::integer
      from public.get_channel_unread_counts(m.area_id) as u
    ), 0) as unread_count,
    (
      select min(e.starts_at)
      from public.events e
      where e.area_id = m.area_id
        and e.status = 'scheduled'
        and e.starts_at + e.duration_minutes * interval '1 minute' > now()
    ) as next_event_starts_at
  from public.memberships m
  where m.user_id = (select auth.uid())
    and private.has_membership_access(m.area_id);
$$;

revoke all on function public.get_my_member_area_summaries() from public, anon;
grant execute on function public.get_my_member_area_summaries() to authenticated;

notify pgrst, 'reload schema';
