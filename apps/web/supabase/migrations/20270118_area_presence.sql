-- "Online agora" from the database. Realtime Presence lets the browser pick its
-- own key, so a member could make someone else look online. Here each row is
-- written only by the RPC, with user_id = auth.uid(); the Realtime channel of
-- 20270117 stays only as a "something changed" signal.
create table public.area_presence (
  area_id uuid not null references public.member_areas(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  activity jsonb,
  last_seen_at timestamptz not null default now(),
  primary key (area_id, user_id),
  -- Same shapes as parsePresenceActivity (@vippin/core/domain/community-presence).
  constraint area_presence_activity_format check (
    activity is null or (
      jsonb_typeof(activity) = 'object' and (
        (activity->>'kind' in ('home', 'agenda', 'people', 'jobs', 'community')
          and activity - 'kind' = '{}'::jsonb)
        or (activity->>'kind' = 'channel'
          and jsonb_typeof(activity->'channel') = 'string'
          and char_length(activity->>'channel') between 1 and 80
          and activity - 'kind' - 'channel' = '{}'::jsonb)
        or (activity->>'kind' = 'video'
          and jsonb_typeof(activity->'videoId') = 'string'
          and activity->>'videoId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          and activity - 'kind' - 'videoId' = '{}'::jsonb)
      )
    )
  )
);
create index area_presence_recent on public.area_presence(area_id, last_seen_at desc);

-- No direct access: reads and writes go through the RPCs below.
alter table public.area_presence enable row level security;
revoke all on public.area_presence from public, anon, authenticated;
grant all on public.area_presence to service_role;

-- Marks the logged-in user as online in the area (on join, every 30 s and when
-- the activity changes). Never takes a user id from the client.
create function public.touch_area_presence(p_area_id uuid, p_activity jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or not private.has_membership_access(p_area_id) then
    raise exception 'Você não tem acesso a esta área.' using errcode = '42501';
  end if;
  insert into public.area_presence as presence (area_id, user_id, activity, last_seen_at)
  values (p_area_id, viewer, p_activity, now())
  on conflict (area_id, user_id) do update set
    activity = excluded.activity,
    last_seen_at = now();
end;
$$;
revoke all on function public.touch_area_presence(uuid, jsonb) from public, anon;
grant execute on function public.touch_area_presence(uuid, jsonb) to authenticated;

-- Leaves the area right away (closing the page), instead of waiting to expire.
create function public.leave_area_presence(p_area_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.area_presence
  where area_id = p_area_id and user_id = (select auth.uid());
$$;
revoke all on function public.leave_area_presence(uuid) from public, anon;
grant execute on function public.leave_area_presence(uuid) to authenticated;

-- Who is online now (seen in the last 90 s), for participants of the area. A
-- channel the viewer's plan does not include never shows its name.
create function public.list_area_presence(p_area_id uuid)
returns table (user_id uuid, activity jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_membership_access(p_area_id) then
    raise exception 'Você não tem acesso a esta área.' using errcode = '42501';
  end if;
  return query
    select p.user_id,
      case
        when p.activity->>'kind' = 'channel' and not exists (
          select from public.community_channels c
          where c.area_id = p_area_id and c.name = p.activity->>'channel'
            and private.has_membership_access(p_area_id, c.plan_ids)
        ) then '{"kind": "community"}'::jsonb
        else p.activity
      end
    from public.area_presence p
    where p.area_id = p_area_id and p.last_seen_at > now() - interval '90 seconds';
end;
$$;
revoke all on function public.list_area_presence(uuid) from public, anon;
grant execute on function public.list_area_presence(uuid) to authenticated;

notify pgrst, 'reload schema';
