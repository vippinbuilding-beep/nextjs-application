-- Notificações da comunidade (issue #25, entrega 2).
--
-- Tipos novos: `community_mention` (alguém citou você), `community_reply`
-- (resposta no seu post) e `community_announcement` (post do criador num
-- canal `creator_only`, vai para todos os membros com acesso ao canal).
-- Criadas por trigger `after insert` em `community_posts`; as menções já
-- chegam filtradas (só quem enxerga o canal) pelo trigger de insert.

alter table public.notifications
  drop constraint if exists notifications_type_valid;
alter table public.notifications
  add constraint notifications_type_valid
  check (type in (
    'ask_me_new_question',
    'ask_me_answered',
    'ask_me_refunded',
    'ask_me_payment_confirmed',
    'ask_me_deadline_soon',
    'ask_me_expired',
    'product_purchase_confirmed',
    'product_sale',
    'product_access_granted',
    'product_free_claim',
    'product_new_comment',
    'product_comment_reply',
    'profile_onboarding_complete',
    'profile_updated',
    'pix_transfer_sent',
    'pix_transfer_failed',
    'physical_order_paid',
    'physical_sale',
    'shipment_deadline_soon',
    'shipment_label_ready',
    'shipment_posted',
    'shipment_delivered',
    'shipment_problem',
    'order_released',
    'order_refunded',
    'order_return_requested',
    'community_mention',
    'community_reply',
    'community_announcement'
  ));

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
  parent_author uuid;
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
  post_href := case
    when creator_slug is null then base_href
    when new.parent_id is null then base_href || '?post=' || new.id::text
    else base_href || '?thread=' || new.parent_id::text
  end;

  meta := jsonb_build_object(
    'areaId', new.area_id,
    'channelId', new.channel_id,
    'postId', new.id,
    'parentId', new.parent_id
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

  -- Resposta na thread: avisa o autor do post original.
  if new.parent_id is not null then
    select author_id into parent_author
    from public.community_posts
    where id = new.parent_id;

    if parent_author is not null
      and parent_author <> new.author_id
      and not (parent_author = any (new.mentions)) then
      insert into public.notifications (user_id, type, title, body, href, metadata)
      values (
        parent_author,
        'community_reply',
        author_name || ' respondeu seu post em #' || channel_row.name,
        excerpt,
        post_href,
        meta
      );
    end if;
  end if;

  -- Aviso: post do criador num canal `creator_only` vai para todos os membros
  -- com acesso ao canal, numa só query.
  if new.parent_id is null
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
      and m.status = 'ativa'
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

drop trigger if exists community_posts_notify on public.community_posts;
create trigger community_posts_notify
  after insert on public.community_posts
  for each row
  execute function private.community_posts_notify();

notify pgrst, 'reload schema';
