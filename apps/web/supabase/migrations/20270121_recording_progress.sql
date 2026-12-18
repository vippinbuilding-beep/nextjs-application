create table public.recording_progress (
  user_id uuid not null references public.profiles(id) on delete cascade,
  recording_id uuid not null references public.recordings(id) on delete cascade,
  position_seconds numeric not null check (position_seconds >= 0 and position_seconds < 'Infinity'),
  duration_seconds numeric check (duration_seconds > 0 and duration_seconds < 'Infinity'),
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, recording_id),
  check (position_seconds <= duration_seconds)
);
create index recording_progress_recent on public.recording_progress(user_id, updated_at desc);

alter table public.recording_progress enable row level security;
revoke all on public.recording_progress from public, anon, authenticated;
grant all on public.recording_progress to service_role;
grant select on public.recording_progress to authenticated;
create policy recording_progress_read on public.recording_progress for select to authenticated
  using (user_id = (select auth.uid()) and exists (
    select from public.recordings r where r.id = recording_id and r.published
  ));

-- Only the RPC can write, so clients cannot reset completion or forge timestamps.
create function public.save_recording_progress(p_recording_id uuid, p_position numeric, p_duration numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or not exists (
    select from public.recordings r where r.id = p_recording_id and r.published
      and private.has_recording_access(r.id)
  ) then
    raise exception 'Você não tem acesso a este vídeo.' using errcode = '42501';
  end if;
  if p_position is null or p_position < 0 or p_position >= 'Infinity'
    or p_duration <= 0 or p_duration >= 'Infinity' then
    raise exception 'Posição ou duração inválida.' using errcode = '22023';
  end if;

  insert into public.recording_progress as progress
    (user_id, recording_id, position_seconds, duration_seconds, completed)
  values (viewer, p_recording_id, least(p_position, p_duration), p_duration,
    p_duration is not null and p_position >= p_duration * 0.9)
  on conflict (user_id, recording_id) do update set
    position_seconds = excluded.position_seconds,
    duration_seconds = excluded.duration_seconds,
    completed = progress.completed or excluded.completed,
    updated_at = now();
end;
$$;
revoke all on function public.save_recording_progress(uuid, numeric, numeric) from public, anon;
grant execute on function public.save_recording_progress(uuid, numeric, numeric) to authenticated;
