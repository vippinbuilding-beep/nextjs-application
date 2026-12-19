-- Resposta citada no lugar das threads e avisos só leitura (comunidade estilo
-- Discord).
--
-- `reply_to_id` aponta a mensagem citada (mesmo canal, não apagada) e a
-- resposta entra no fluxo do canal. As threads antigas viram respostas
-- citadas (`from_thread = true`), com o `created_at` original; elas não
-- contam como não lidas (já foram lidas ou eram respostas escondidas).
--
-- `parent_id`, `reply_count` e `last_reply_at` ficam no banco só como
-- histórico (como `product_comments`): post novo com `parent_id` é recusado,
-- e o gatilho de contagem de respostas nunca mais acha `parent_id` em post
-- novo.
--
-- Avisos só leitura: em canal `creator_only` só o criador publica, também
-- respondendo (a exceção de thread em `can_post_in_community` saiu).
--
-- As funções redefinidas aqui partem da definição atual do banco:
-- `community_posts_notify` já com o filtro `m.status in ('ativa',
-- 'inadimplente')` de 20261220.

-- ── 1. Colunas ──────────────────────────────────────────────────────────────

alter table public.community_posts
  add column if not exists reply_to_id uuid
    references public.community_posts (id) on delete set null;

create index if not exists community_posts_reply_to_idx
  on public.community_posts (reply_to_id)
  where reply_to_id is not null;

alter table public.community_posts
  add column if not exists from_thread boolean not null default false;

-- O feed do canal e a contagem de não lidas não filtram mais `parent_id is
-- null` (as respostas entram no fluxo), então o índice parcial do canal
-- deixou de servir: entra um índice inteiro. O índice das threads
-- (`community_posts_parent_created_idx`) fica: nenhuma consulta do app usa
-- mais, mas o `on delete cascade` de `parent_id` procura as respostas por ele
-- quando um post é excluído de vez (conta, canal ou área apagados).
create index if not exists community_posts_channel_created_all_idx
  on public.community_posts (channel_id, created_at desc);

drop index if exists public.community_posts_channel_created_idx;

-- ── 2. Insert: sem thread, citação válida ───────────────────────────────────

create or replace function private.community_posts_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  channel_area_id uuid;
  channel_plan_ids uuid[];
  quoted_row public.community_posts%rowtype;
begin
  select area_id, plan_ids into channel_area_id, channel_plan_ids
  from public.community_channels
  where id = new.channel_id;

  if channel_area_id is null then
    raise exception 'Canal não encontrado.';
  end if;

  new.area_id := channel_area_id;

  -- Threads foram trocadas por resposta citada (`reply_to_id`).
  if new.parent_id is not null then
    raise exception 'Threads foram desativadas.'
      using errcode = 'check_violation';
  end if;

  if new.reply_to_id is not null then
    select * into quoted_row
    from public.community_posts
    where id = new.reply_to_id;

    if quoted_row.id is null or quoted_row.channel_id <> new.channel_id then
      raise exception 'Resposta inválida: a mensagem citada não está neste canal.';
    end if;
    if quoted_row.deleted_at is not null then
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

  new.from_thread := false;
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

-- ── 3. Update: citação e origem imutáveis ───────────────────────────────────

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
    or new.from_thread is distinct from old.from_thread
    or new.created_at is distinct from old.created_at then
    raise exception 'Esse campo do post não pode mudar.';
  end if;

  -- A citação não muda; só vira nula quando a original é removida de vez
  -- (`on delete set null` da FK, que roda num gatilho interno).
  if new.reply_to_id is distinct from old.reply_to_id
    and not (new.reply_to_id is null and pg_trigger_depth() > 1) then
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

-- ── 4. Avisos só leitura ────────────────────────────────────────────────────

-- O usuário logado pode publicar neste canal? Dono sempre; membro com
-- acesso ao canal, não silenciado e só em canal `members`. O segundo
-- argumento (antigo `parent_id`) é ignorado: fica só para manter a
-- assinatura usada pela policy de insert.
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
          and c.post_policy = 'members'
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

-- ── 5. Notificações: resposta citada e aviso só sem citação ────────────────

create or replace function private.community_posts_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  channel_row public.community_channels%rowtype;
  area_row public.member_areas%rowtype;
  creator_slug text;
  author_name text;
  excerpt text;
  base_href text;
  post_href text;
  meta jsonb;
  quoted_author uuid;
begin
  select * into channel_row from public.community_channels where id = new.channel_id;
  select * into area_row from public.member_areas where id = new.area_id;
  select slug into creator_slug from public.profiles where id = area_row.creator_id;

  select coalesce(
    nullif(btrim(p.creator_name), ''),
    nullif(btrim(p.name), ''),
    nullif(btrim(p.display_name), ''),
    'Alguém'
  )
  into author_name
  from public.profiles p
  where p.id = new.author_id;
  author_name := coalesce(author_name, 'Alguém');

  excerpt := btrim(regexp_replace(new.body, '\s+', ' ', 'g'));
  if excerpt = '' then
    excerpt := 'Enviou uma imagem.';
  elsif char_length(excerpt) > 140 then
    excerpt := left(excerpt, 139) || '…';
  end if;

  base_href := case
    when creator_slug is null then '/my-memberships'
    else '/@' || creator_slug || '/membros/comunidade/' || channel_row.name
  end;
  -- Sem slug não há página do canal: fica a lista de áreas.
  post_href := case
    when creator_slug is null then base_href
    else base_href || '?post=' || new.id::text
  end;

  meta := jsonb_build_object(
    'areaId', new.area_id,
    'channelId', new.channel_id,
    'postId', new.id,
    'replyToId', new.reply_to_id
  );

  -- Menções.
  if cardinality(new.mentions) > 0 then
    insert into public.notifications (user_id, type, title, body, href, metadata)
    select
      mention.id,
      'community_mention',
      author_name || ' mencionou você em #' || channel_row.name,
      excerpt,
      post_href,
      meta
    from unnest(new.mentions) as mention(id);
  end if;

  -- Resposta citada: avisa o autor da mensagem original, só se ele ainda
  -- enxerga o canal (dono ou membro com acesso ao plano). Quem saiu, foi
  -- removido ou mudou para um plano sem o canal não recebe o trecho (para
  -- não vazar o post pela notificação, como nas menções).
  if new.reply_to_id is not null then
    select author_id into quoted_author
    from public.community_posts
    where id = new.reply_to_id;

    if quoted_author is not null
      and quoted_author <> new.author_id
      and not (quoted_author = any (new.mentions))
      and private.user_has_membership_access(quoted_author, new.area_id, channel_row.plan_ids) then
      insert into public.notifications (user_id, type, title, body, href, metadata)
      values (
        quoted_author,
        'community_reply',
        author_name || ' respondeu você em #' || channel_row.name,
        excerpt,
        post_href,
        meta
      );
    end if;
  end if;

  -- Aviso: post do criador, sem citação, num canal `creator_only` vai para
  -- todos os membros com acesso ao canal, numa só query. Resposta do criador
  -- citando um aviso notifica só quem foi respondido.
  if new.reply_to_id is null
    and channel_row.post_policy = 'creator_only'
    and new.author_id = area_row.creator_id
    and area_row.status = 'active' then
    insert into public.notifications (user_id, type, title, body, href, metadata)
    select
      m.user_id,
      'community_announcement',
      'Novo aviso em ' || area_row.name,
      excerpt,
      post_href,
      meta
    from public.memberships m
    where m.area_id = new.area_id
      and m.status in ('ativa', 'inadimplente')
      and (m.active_until is null or m.active_until > now())
      and (
        channel_row.plan_ids is null
        or m.plan_id = any (channel_row.plan_ids)
      )
      and m.user_id <> new.author_id
      and not (m.user_id = any (new.mentions));
  end if;

  return null;
end;
$$;

revoke all on function private.community_posts_notify() from public;

-- ── 6. Não lidas: threads convertidas não contam ────────────────────────────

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
          and not p.from_thread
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

-- ── 7. Conversão das threads ────────────────────────────────────────────────

-- Cada resposta de thread vira resposta citada do post original, mantendo o
-- `created_at`. Os gatilhos de update (que proíbem mudar `parent_id` e
-- mexeriam no contador) ficam desligados só durante a instrução. Devolve
-- quantas linhas converteu; rodar de novo não converte nada.
create or replace function private.convert_thread_replies()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  converted integer;
begin
  alter table public.community_posts disable trigger community_posts_before_update;
  alter table public.community_posts disable trigger community_posts_reply_counter;

  update public.community_posts
  set reply_to_id = parent_id,
      parent_id = null,
      from_thread = true
  where parent_id is not null;
  get diagnostics converted = row_count;

  alter table public.community_posts enable trigger community_posts_before_update;
  alter table public.community_posts enable trigger community_posts_reply_counter;

  return converted;
end;
$$;

revoke all on function private.convert_thread_replies() from public;

select private.convert_thread_replies();

notify pgrst, 'reload schema';
