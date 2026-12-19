-- Não lidas por canal da comunidade (issue #25, entrega 2).
--
-- `community_channel_reads` guarda até quando cada usuário leu cada canal.
-- `get_channel_unread_counts` é SECURITY INVOKER: conta só o que a RLS deixa
-- o usuário ler (posts do canal, sem respostas de thread, sem os próprios).
-- O badge mostra no máximo "99+", então a contagem para em 100.
-- (O silenciar membro, `memberships.muted_until`, entrou em 20261212.)

create table if not exists public.community_channel_reads (
  channel_id   uuid        not null references public.community_channels (id) on delete cascade,
  user_id      uuid        not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create index if not exists community_channel_reads_user_idx
  on public.community_channel_reads (user_id);

-- Grants explícitos: projetos novos do Supabase não expõem tabelas à API
-- por padrão. A RLS continua decidindo quais linhas cada um vê.
grant select, insert, update on public.community_channel_reads to authenticated;
grant all on public.community_channel_reads to service_role;

alter table public.community_channel_reads enable row level security;

drop policy if exists "Users read own channel reads" on public.community_channel_reads;
create policy "Users read own channel reads"
  on public.community_channel_reads for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users insert own channel reads" on public.community_channel_reads;
create policy "Users insert own channel reads"
  on public.community_channel_reads for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.community_channels c
      where c.id = community_channel_reads.channel_id
    )
  );

drop policy if exists "Users update own channel reads" on public.community_channel_reads;
create policy "Users update own channel reads"
  on public.community_channel_reads for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.community_channels c
      where c.id = community_channel_reads.channel_id
    )
  );

create or replace function public.get_channel_unread_counts(p_area_id uuid)
returns table (channel_id uuid, unread_count integer)
language sql
stable
security invoker
set search_path = public
as $$
  select
    c.id as channel_id,
    (
      select count(*)::integer
      from (
        select 1
        from public.community_posts p
        where p.channel_id = c.id
          and p.parent_id is null
          and p.deleted_at is null
          and p.author_id <> (select auth.uid())
          -- Sem leitura registrada: conta a partir da entrada na área.
          and p.created_at > coalesce(
            r.last_read_at,
            (
              select m.created_at
              from public.memberships m
              where m.area_id = p_area_id
                and m.user_id = (select auth.uid())
            ),
            '-infinity'::timestamptz
          )
        limit 100
      ) as unread
    ) as unread_count
  from public.community_channels c
  left join public.community_channel_reads r
    on r.channel_id = c.id
   and r.user_id = (select auth.uid())
  where c.area_id = p_area_id;
$$;

revoke all on function public.get_channel_unread_counts(uuid) from public, anon;
grant execute on function public.get_channel_unread_counts(uuid) to authenticated;

notify pgrst, 'reload schema';
