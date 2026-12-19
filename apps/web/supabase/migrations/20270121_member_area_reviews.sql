create table public.member_area_reviews (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references public.member_areas(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  text text not null check (char_length(btrim(text, E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) between 10 and 2000),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (area_id, user_id)
);
create index member_area_reviews_recent on public.member_area_reviews(area_id, created_at desc);
alter table public.member_area_reviews enable row level security;
revoke all on public.member_area_reviews from public, anon, authenticated;
grant select, delete, insert(area_id,user_id,rating,text), update(area_id,user_id,rating,text,hidden)
  on public.member_area_reviews to authenticated;

-- Merge overlapping paid cycles before counting elapsed seconds. A checkout
-- date or the creation date of a reused manual membership is not a payment.
create function private.review_access(p_area uuid, p_user uuid, p_at timestamptz)
returns table(paid_seconds bigint, still_member boolean, available_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with cycles as (
    select greatest(c.period_start,c.paid_at) as starts,
      least(coalesce(c.period_end,s.current_period_end),m.canceled_at,m.active_until,
        case when c.paid_at <= m.access_cut_at then m.access_cut_at end) as ends
    from public.membership_charges c
    join public.member_subscriptions s on s.id=c.subscription_id
    -- The subscription link survives when the same membership becomes manual.
    join public.memberships m on m.id=s.membership_id
      and m.area_id=c.area_id and m.user_id=c.user_id
    where c.area_id=p_area and c.user_id=p_user and c.status='paid'
      and coalesce(c.period_end,s.current_period_end) is not null
  ), periods as (
    select unnest(range_agg(tstzrange(starts,ends))) as span
    from cycles where starts < ends and starts <= p_at
  ), duration as (
    select floor(sum(extract(epoch from least(upper(span),p_at)-lower(span))))::bigint as seconds,
      max(upper(span)) as expires
    from periods
  )
  select seconds, exists (
    select 1 from public.memberships m where m.area_id=p_area and m.user_id=p_user
      and m.status in ('ativa','inadimplente') and (m.active_until is null or m.active_until > now())
  ), case when seconds < 604800 and expires >= p_at + (604800-seconds)*interval '1 second'
          then p_at + (604800-seconds)*interval '1 second' end
  from duration
$$;
revoke all on function private.review_access(uuid,uuid,timestamptz) from public,anon,authenticated;

create function private.can_review_member_area(p_area uuid,p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user=auth.uid() and exists (
    select 1 from public.member_areas a, private.review_access(p_area,p_user,now()) access
    where a.id=p_area and a.creator_id<>p_user and access.paid_seconds>=604800
  )
$$;
revoke all on function private.can_review_member_area(uuid,uuid) from public,anon;
grant execute on function private.can_review_member_area(uuid,uuid) to authenticated;

create policy review_read on public.member_area_reviews for select to authenticated using (
  user_id=(select auth.uid()) or exists (
    select 1 from public.member_areas a where a.id=area_id and a.creator_id=(select auth.uid()))
);
create policy review_create on public.member_area_reviews for insert to authenticated with check (
  user_id=(select auth.uid()) and not hidden and private.can_review_member_area(area_id,user_id)
);
create policy review_edit on public.member_area_reviews for update to authenticated
  using (user_id=(select auth.uid()))
  with check (user_id=(select auth.uid()) and private.can_review_member_area(area_id,user_id));
create policy review_moderate on public.member_area_reviews for update to authenticated
  using (exists (select 1 from public.member_areas a where a.id=area_id and a.creator_id=(select auth.uid())))
  with check (exists (select 1 from public.member_areas a where a.id=area_id and a.creator_id=(select auth.uid())));
create policy review_delete on public.member_area_reviews for delete to authenticated
  using (user_id=(select auth.uid()));

-- RLS controls rows. PostgREST upserts also assign the conflict keys, so
-- check their values and the role-specific fields before every update.
create function private.guard_member_area_review() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.area_id,new.user_id,new.id,new.created_at) is distinct from
     (old.area_id,old.user_id,old.id,old.created_at)
     or (old.user_id=auth.uid() and new.hidden<>old.hidden)
     or (old.user_id<>auth.uid() and (new.rating,new.text) is distinct from (old.rating,old.text)) then
    raise insufficient_privilege;
  end if;
  new.updated_at := now();
  return new;
end
$$;
create trigger guard_member_area_review before update on public.member_area_reviews
  for each row execute function private.guard_member_area_review();

create function private.review_items(p_area uuid,p_scope text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'rating',r.rating,'text',r.text,'created_at',r.created_at,'updated_at',r.updated_at,
    'author_id',p.id,'author_name',coalesce(nullif(btrim(p.consumer_name),''),
      nullif(btrim(p.creator_name),''),'Membro'),
    'avatar_path',p.avatar_path,'avatar_url',p.avatar_url,
    'member_for_days',coalesce(access.paid_seconds/86400,0),'still_member',access.still_member
  ) || case when p_scope='owner' then jsonb_build_object('hidden',r.hidden) else '{}'::jsonb end
  order by r.created_at desc,r.id),'[]'::jsonb)
  from public.member_area_reviews r
  join public.member_areas a on a.id=r.area_id
  join public.profiles p on p.id=r.user_id
  cross join lateral private.review_access(r.area_id,r.user_id,r.created_at) access
  where r.area_id=p_area and (
    (p_scope='public' and a.status='active' and not r.hidden)
    or (p_scope='owner' and a.creator_id=auth.uid())
    or (p_scope='mine' and r.user_id=auth.uid())
  )
$$;
revoke all on function private.review_items(uuid,text) from public,anon,authenticated;

create function public.get_member_area_reviews(p_area_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.review_items(p_area_id,'public')
$$;
create function public.get_member_area_owner_reviews(p_area_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.review_items(p_area_id,'owner')
$$;
create function public.get_my_member_area_review(p_area_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('review',private.review_items(p_area_id,'mine')->0,
    'access',jsonb_build_object('owner',a.creator_id=auth.uid(),
      'paidSeconds',access.paid_seconds,'availableAt',access.available_at))
  from public.member_areas a, private.review_access(p_area_id,auth.uid(),now()) access
  where a.id=p_area_id and auth.uid() is not null and
    (a.status='active' or a.creator_id=auth.uid() or access.paid_seconds is not null
      or exists (select 1 from public.member_area_reviews r where r.area_id=a.id and r.user_id=auth.uid()))
$$;
revoke all on function public.get_member_area_reviews(uuid) from public;
grant execute on function public.get_member_area_reviews(uuid) to anon,authenticated;
revoke all on function public.get_member_area_owner_reviews(uuid),public.get_my_member_area_review(uuid) from public,anon;
grant execute on function public.get_member_area_owner_reviews(uuid),public.get_my_member_area_review(uuid) to authenticated;
notify pgrst, 'reload schema';
