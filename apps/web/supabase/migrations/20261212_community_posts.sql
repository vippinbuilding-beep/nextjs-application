-- Posts da comunidade (issue #25, entrega 2).
--
-- Um post é uma mensagem num canal; `parent_id` não nulo é uma resposta de
-- thread (um nível só). `area_id` é copiado do canal pelo trigger (RLS e
-- filtro do Realtime). Apagar é "soft delete": o trigger limpa corpo, anexos
-- e menções e deixa a lápide, para o UPDATE chegar pelo Realtime a todos
-- (com RLS, o Realtime só entrega linhas que o assinante ainda pode ler).
--
-- Silenciar membro: `memberships.muted_until` (não posta até essa data).
-- Imagens: bucket privado `community`, em `{areaId}/{userId}/{uuid}-{arquivo}`,
-- com upload por signed URL gerada numa Route Handler (sem policy de escrita
-- para o browser).

alter table public.memberships
  add column if not exists muted_until timestamptz;

create table if not exists public.community_posts (
  id            uuid        primary key default gen_random_uuid(),
  channel_id    uuid        not null references public.community_channels (id) on delete cascade,
  area_id       uuid        not null references public.member_areas (id) on delete cascade,
  author_id     uuid        not null references public.profiles (id) on delete cascade,
  parent_id     uuid        references public.community_posts (id) on delete cascade,
  body          text        not null default '',
  attachments   jsonb       not null default '[]'::jsonb,
  mentions      uuid[]      not null default '{}',
  reply_count   integer     not null default 0,
  last_reply_at timestamptz,
  pinned_at     timestamptz,
  edited_at     timestamptz,
  deleted_at    timestamptz,
  deleted_by    uuid        references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now()
);

create index if not exists community_posts_channel_created_idx
  on public.community_posts (channel_id, created_at desc)
  where parent_id is null;

create index if not exists community_posts_parent_created_idx
  on public.community_posts (parent_id, created_at)
  where parent_id is not null;

create index if not exists community_posts_channel_pinned_idx
  on public.community_posts (channel_id, pinned_at desc)
  where pinned_at is not null;

create index if not exists community_posts_author_idx
  on public.community_posts (author_id);

alter table public.community_posts
  drop constraint if exists community_posts_body_len;
alter table public.community_posts
  add constraint community_posts_body_len
  check (
    char_length(body) <= 4000
    and (
      deleted_at is not null
      or char_length(btrim(body)) >= 1
      or jsonb_array_length(attachments) > 0
    )
  );

alter table public.community_posts
  drop constraint if exists community_posts_attachments_shape;
alter table public.community_posts
  add constraint community_posts_attachments_shape
  check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 10);

alter table public.community_posts
  drop constraint if exists community_posts_mentions_len;
alter table public.community_posts
  add constraint community_posts_mentions_len
  check (cardinality(mentions) <= 20);

alter table public.community_posts
  drop constraint if exists community_posts_reply_count_non_negative;
alter table public.community_posts
  add constraint community_posts_reply_count_non_negative
  check (reply_count >= 0);

-- ── Helpers ────────────────────────────────────────────────────────────────

-- Anexos: lista de objetos `{ path, mime?, width?, height? }`, e o caminho
-- precisa estar na pasta do autor dentro da área.
create or replace function private.community_attachments_valid(
  p_attachments jsonb,
  p_area_id uuid,
  p_author_id uuid
)
returns boolean
language sql
immutable
as $$
  select not exists (
    select 1
    from jsonb_array_elements(p_attachments) as item
    where jsonb_typeof(item) <> 'object'
      or jsonb_typeof(item -> 'path') <> 'string'
      or (item ->> 'path') not like (p_area_id::text || '/' || p_author_id::text || '/%')
      or (item ->> 'path') like '%..%'
  );
$$;

-- O usuário logado pode publicar neste canal? Dono sempre; membro com
-- acesso ao canal, não silenciado e, em canal `creator_only`, só em thread.
create or replace function private.can_post_in_community(
  p_channel_id uuid,
  p_parent_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.community_channels c
    join public.member_areas a on a.id = c.area_id
    where c.id = p_channel_id
      and (
        a.creator_id = (select auth.uid())
        or (
          private.user_has_membership_access((select auth.uid()), c.area_id, c.plan_ids)
          and (c.post_policy = 'members' or p_parent_id is not null)
          and not exists (
            select 1
            from public.memberships m
            where m.area_id = c.area_id
              and m.user_id = (select auth.uid())
              and m.muted_until > now()
          )
        )
      )
  );
$$;

revoke all on function private.can_post_in_community(uuid, uuid) from public;
grant execute on function private.can_post_in_community(uuid, uuid) to authenticated;

-- ── Triggers ───────────────────────────────────────────────────────────────

create or replace function private.community_posts_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  channel_area_id uuid;
  channel_plan_ids uuid[];
  parent_row public.community_posts%rowtype;
begin
  select area_id, plan_ids into channel_area_id, channel_plan_ids
  from public.community_channels
  where id = new.channel_id;

  if channel_area_id is null then
    raise exception 'Canal não encontrado.';
  end if;

  new.area_id := channel_area_id;

  if new.parent_id is not null then
    select * into parent_row
    from public.community_posts
    where id = new.parent_id;

    if parent_row.id is null
      or parent_row.channel_id <> new.channel_id
      or parent_row.parent_id is not null then
      raise exception 'Resposta inválida: o post original não está neste canal.';
    end if;
    if parent_row.deleted_at is not null then
      raise exception 'Esse post foi apagado.';
    end if;
  end if;

  if not private.community_attachments_valid(new.attachments, new.area_id, new.author_id) then
    raise exception 'Anexo inválido.'
      using errcode = 'check_violation',
            constraint = 'community_posts_attachments_path';
  end if;

  -- Menções: sem repetir, sem o autor e só quem enxerga o canal (para não
  -- vazar o post pela notificação).
  new.mentions := coalesce((
    select array_agg(m.id)
    from (
      select distinct mention.id
      from unnest(new.mentions) as mention(id)
      where mention.id <> new.author_id
        and private.user_has_membership_access(mention.id, new.area_id, channel_plan_ids)
      limit 20
    ) as m
  ), '{}');

  new.reply_count := 0;
  new.last_reply_at := null;
  new.pinned_at := null;
  new.edited_at := null;
  new.deleted_at := null;
  new.deleted_by := null;
  new.created_at := now();

  return new;
end;
$$;

revoke all on function private.community_posts_before_insert() from public;

drop trigger if exists community_posts_before_insert on public.community_posts;
create trigger community_posts_before_insert
  before insert on public.community_posts
  for each row
  execute function private.community_posts_before_insert();

-- Quem muda o quê: o autor edita corpo/anexos; autor ou dono apagam; só o
-- dono fixa. Contadores de resposta só mudam pelos triggers internos.
create or replace function private.community_posts_before_update()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  uid uuid := (select auth.uid());
  is_owner boolean;
begin
  if new.channel_id is distinct from old.channel_id
    or new.area_id is distinct from old.area_id
    or new.author_id is distinct from old.author_id
    or new.parent_id is distinct from old.parent_id
    or new.created_at is distinct from old.created_at then
    raise exception 'Esse campo do post não pode mudar.';
  end if;

  -- Atualização interna (contador de respostas) ou service role.
  if pg_trigger_depth() > 1 or uid is null then
    return new;
  end if;

  if new.reply_count is distinct from old.reply_count
    or new.last_reply_at is distinct from old.last_reply_at then
    raise exception 'Esse campo do post não pode mudar.';
  end if;

  is_owner := private.is_member_area_owner(old.area_id);

  -- Lápide é definitiva.
  if old.deleted_at is not null then
    raise exception 'Esse post foi apagado.';
  end if;

  if new.deleted_at is not null then
    if uid <> old.author_id and not is_owner then
      raise exception 'Você não pode apagar esse post.' using errcode = '42501';
    end if;
    new.deleted_at := now();
    new.deleted_by := uid;
    new.body := '';
    new.attachments := '[]'::jsonb;
    new.mentions := '{}';
    new.pinned_at := null;
    new.edited_at := old.edited_at;
    return new;
  end if;

  new.deleted_by := old.deleted_by;
  new.mentions := old.mentions;

  if new.pinned_at is distinct from old.pinned_at then
    if not is_owner then
      raise exception 'Só o criador fixa posts.' using errcode = '42501';
    end if;
    if old.parent_id is not null then
      raise exception 'Só posts do canal podem ser fixados.';
    end if;
    if new.pinned_at is not null then
      new.pinned_at := now();
    end if;
  end if;

  if new.body is distinct from old.body or new.attachments is distinct from old.attachments then
    if uid <> old.author_id then
      raise exception 'Só o autor edita o post.' using errcode = '42501';
    end if;
    if not private.community_attachments_valid(new.attachments, old.area_id, old.author_id) then
      raise exception 'Anexo inválido.'
        using errcode = 'check_violation',
              constraint = 'community_posts_attachments_path';
    end if;
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;

  return new;
end;
$$;

drop trigger if exists community_posts_before_update on public.community_posts;
create trigger community_posts_before_update
  before update on public.community_posts
  for each row
  execute function private.community_posts_before_update();

-- Contador de respostas da thread (o membro não pode escrever no post pai).
create or replace function private.community_posts_reply_counter()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.parent_id is null then
    return null;
  end if;

  if tg_op = 'INSERT' then
    update public.community_posts
    set reply_count = reply_count + 1,
        last_reply_at = new.created_at
    where id = new.parent_id;
  elsif old.deleted_at is null and new.deleted_at is not null then
    update public.community_posts
    set reply_count = greatest(reply_count - 1, 0)
    where id = new.parent_id;
  end if;

  return null;
end;
$$;

revoke all on function private.community_posts_reply_counter() from public;

drop trigger if exists community_posts_reply_counter on public.community_posts;
create trigger community_posts_reply_counter
  after insert or update of deleted_at on public.community_posts
  for each row
  execute function private.community_posts_reply_counter();

-- Grants explícitos: projetos novos do Supabase não expõem tabelas à API
-- por padrão. A RLS continua decidindo quais linhas cada um vê.
grant select, insert, update on public.community_posts to authenticated;
grant all on public.community_posts to service_role;

-- ── RLS ────────────────────────────────────────────────────────────────────

alter table public.community_posts enable row level security;

-- Lê quem enxerga o canal (a policy de community_channels faz a checagem).
-- Lápides continuam legíveis, já sem conteúdo.
drop policy if exists "Community posts readable with channel access" on public.community_posts;
create policy "Community posts readable with channel access"
  on public.community_posts for select
  to authenticated
  using (
    exists (
      select 1
      from public.community_channels c
      where c.id = community_posts.channel_id
    )
  );

drop policy if exists "Members create community posts" on public.community_posts;
create policy "Members create community posts"
  on public.community_posts for insert
  to authenticated
  with check (
    author_id = (select auth.uid())
    and private.can_post_in_community(community_posts.channel_id, community_posts.parent_id)
  );

-- O trigger decide o que cada um pode mudar.
drop policy if exists "Authors and owners update community posts" on public.community_posts;
create policy "Authors and owners update community posts"
  on public.community_posts for update
  to authenticated
  using (
    private.has_membership_access(community_posts.area_id)
    and (
      author_id = (select auth.uid())
      or private.is_member_area_owner(community_posts.area_id)
    )
  )
  with check (
    private.has_membership_access(community_posts.area_id)
    and (
      author_id = (select auth.uid())
      or private.is_member_area_owner(community_posts.area_id)
    )
  );

-- Sem delete pelo browser (só soft delete).

-- ── Realtime ───────────────────────────────────────────────────────────────

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'community_posts'
  ) then
    alter publication supabase_realtime add table public.community_posts;
  end if;
end;
$$;

-- ── Storage: imagens dos posts ─────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'community',
  'community',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

notify pgrst, 'reload schema';
