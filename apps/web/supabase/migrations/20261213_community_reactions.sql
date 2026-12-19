-- Reações aos posts da comunidade (issue #25, entrega 2).
--
-- Lista fixa de emojis no MVP (espelhada em `COMMUNITY_REACTIONS` de
-- `@vippin/core/domain/community`). Sem Realtime: a contagem atualiza ao
-- reagir e ao recarregar o canal.

create table if not exists public.community_reactions (
  post_id    uuid        not null references public.community_posts (id) on delete cascade,
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  emoji      text        not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id, emoji)
);

create index if not exists community_reactions_user_idx
  on public.community_reactions (user_id);

alter table public.community_reactions
  drop constraint if exists community_reactions_emoji_valid;
alter table public.community_reactions
  add constraint community_reactions_emoji_valid
  check (emoji in ('👍', '❤️', '😂', '🎉', '🔥', '👀'));

-- Grants explícitos: projetos novos do Supabase não expõem tabelas à API
-- por padrão. A RLS continua decidindo quais linhas cada um vê.
grant select, insert, delete on public.community_reactions to authenticated;
grant all on public.community_reactions to service_role;

alter table public.community_reactions enable row level security;

-- Lê quem lê o post (a policy de community_posts faz a checagem).
drop policy if exists "Community reactions readable with post access" on public.community_reactions;
create policy "Community reactions readable with post access"
  on public.community_reactions for select
  to authenticated
  using (
    exists (
      select 1
      from public.community_posts p
      where p.id = community_reactions.post_id
    )
  );

drop policy if exists "Users react to visible posts" on public.community_reactions;
create policy "Users react to visible posts"
  on public.community_reactions for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.community_posts p
      where p.id = community_reactions.post_id
        and p.deleted_at is null
        and private.has_membership_access(p.area_id)
    )
  );

drop policy if exists "Users remove own reactions" on public.community_reactions;
create policy "Users remove own reactions"
  on public.community_reactions for delete
  to authenticated
  using (user_id = (select auth.uid()));

notify pgrst, 'reload schema';
