create table public.recording_comments (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid not null references public.recordings on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  author_name text not null, author_avatar_url text,
  body text not null check (body ~ '[^[:space:]]' and length(body)<=2000),
  created_at timestamptz not null default now(), deleted_at timestamptz
);
create index recording_comments_recent on public.recording_comments(recording_id,created_at desc)
  where deleted_at is null;
create table public.recording_ratings (
  recording_id uuid not null references public.recordings on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  stars integer not null check (stars between 1 and 5),
  primary key(recording_id,user_id)
);

alter table public.recording_comments enable row level security;
alter table public.recording_ratings enable row level security;
revoke all on public.recording_comments,public.recording_ratings from public,anon,authenticated;
grant all on public.recording_comments,public.recording_ratings to service_role;
grant select,insert(recording_id,body),update(body) on public.recording_comments to authenticated;
grant select,insert(recording_id,user_id,stars),update(recording_id,user_id,stars) on public.recording_ratings to authenticated;

create policy comments_read on public.recording_comments for select to authenticated
  using (deleted_at is null and private.has_recording_access(recording_id));
create policy comments_add on public.recording_comments for insert to authenticated
  with check (user_id=auth.uid() and private.has_recording_access(recording_id));
create policy comments_edit on public.recording_comments for update to authenticated
  using (user_id=auth.uid() and deleted_at is null and private.has_recording_access(recording_id));
create policy ratings_read on public.recording_ratings for select to authenticated
  using (private.has_recording_access(recording_id));
create policy ratings_add on public.recording_ratings for insert to authenticated
  with check (user_id=auth.uid() and exists(select from public.recordings where id=recording_id and creator_id<>auth.uid()));
create policy ratings_edit on public.recording_ratings for update to authenticated
  using (user_id=auth.uid() and private.has_recording_access(recording_id))
  with check (user_id=auth.uid() and exists(select from public.recordings where id=recording_id and creator_id<>auth.uid()));

create function private.recording_author() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  select coalesce(nullif(p.creator_name,''),nullif(p.consumer_name,''),'Membro'),p.avatar_url
    into new.author_name,new.author_avatar_url from public.profiles p where p.id=new.user_id;
  return new;
end $$;
create trigger recording_author before insert on public.recording_comments
  for each row execute function private.recording_author();

create function public.delete_recording_comment(p_comment_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.recording_comments c set deleted_at=now()
  from public.recordings r where c.id=p_comment_id and r.id=c.recording_id
    and c.deleted_at is null and auth.uid() in (c.user_id,r.creator_id);
  if not found then raise insufficient_privilege; end if;
end $$;
revoke all on function public.delete_recording_comment(uuid) from public,anon;
grant execute on function public.delete_recording_comment(uuid) to authenticated;

create function private.refresh_recording_counts() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid := coalesce(new.recording_id,old.recording_id);
begin
  if tg_op='UPDATE' and old.recording_id<>new.recording_id then raise check_violation; end if;
  perform from public.recordings where id=target for update;
  if tg_table_name='recording_comments' then
    update public.recordings set comment_count=(select count(*) from public.recording_comments
      where recording_id=target and deleted_at is null) where id=target;
  else
    update public.recordings set (rating_average,rating_count)=
      (select round(avg(stars),2),count(*) from public.recording_ratings where recording_id=target)
      where id=target;
  end if;
  return null;
end $$;
create trigger recording_comment_count after insert or update or delete on public.recording_comments
  for each row execute function private.refresh_recording_counts();
create trigger recording_rating_count after insert or update or delete on public.recording_ratings
  for each row execute function private.refresh_recording_counts();
