begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-a300-000000000001', 'criador@recordings.vippin'),
  ('00000000-0000-4000-a300-000000000002', 'membro-a@recordings.vippin'),
  ('00000000-0000-4000-a300-000000000003', 'membro-b@recordings.vippin'),
  ('00000000-0000-4000-a300-000000000005', 'removido@recordings.vippin'),
  ('00000000-0000-4000-a300-000000000006', 'estranho@recordings.vippin');

insert into public.profiles (id, email, role, creator_name, slug, name, birth_date, pix_key, pix_key_type) values
  ('00000000-0000-4000-a300-000000000001', 'criador@recordings.vippin', 'creator', 'Criadora', 'criadorarecordings', 'Criador Teste da Silva', '1990-01-01', '123.456.789-09', 'cpf');

insert into public.profiles (id, email, role, name) values
  ('00000000-0000-4000-a300-000000000002', 'membro-a@recordings.vippin', 'consumer', 'Ana'),
  ('00000000-0000-4000-a300-000000000003', 'membro-b@recordings.vippin', 'consumer', 'Bia'),
  ('00000000-0000-4000-a300-000000000005', 'removido@recordings.vippin', 'consumer', 'Rui'),
  ('00000000-0000-4000-a300-000000000006', 'estranho@recordings.vippin', 'consumer', 'Edu');

insert into public.member_areas (id, creator_id, name, status) values
  ('00000000-0000-4000-b300-000000000001', '00000000-0000-4000-a300-000000000001', 'Clube recordings', 'active');

insert into public.member_plans (id, area_id, name, price_cents) values
  ('00000000-0000-4000-c300-00000000000a', '00000000-0000-4000-b300-000000000001', 'Plano A', 1990),
  ('00000000-0000-4000-c300-00000000000b', '00000000-0000-4000-b300-000000000001', 'Plano B', 4990);

insert into public.memberships (area_id, plan_id, user_id, status, canceled_at) values
  ('00000000-0000-4000-b300-000000000001', '00000000-0000-4000-c300-00000000000a', '00000000-0000-4000-a300-000000000002', 'ativa', null),
  ('00000000-0000-4000-b300-000000000001', '00000000-0000-4000-c300-00000000000b', '00000000-0000-4000-a300-000000000003', 'ativa', null),
  ('00000000-0000-4000-b300-000000000001', '00000000-0000-4000-c300-00000000000a', '00000000-0000-4000-a300-000000000005', 'cancelada', now());

insert into public.recordings(area_id,creator_id,title,slug,status,published)
select a.id,a.creator_id,s,s,s, s='ready'
from public.member_areas a cross join unnest(array['ready','uploading','failed']) s
where a.id='00000000-0000-4000-b300-000000000001';
insert into public.recordings(area_id,creator_id,title,slug,status)
values ('00000000-0000-4000-b300-000000000001','00000000-0000-4000-a300-000000000001','Draft','draft','ready');

set local role anon;
do $$ begin
  assert not has_column_privilege('anon','public.recordings','storage_path','select');
  assert not exists(select from public.get_public_recording('criadorarecordings','draft'));
  assert exists(select from public.get_public_recording('criadorarecordings','ready'));
end $$;
reset role;
update public.profiles set pix_key=null,pix_key_type=null where slug='criadorarecordings';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a300-000000000001"}',true);
do $$ begin
  begin
    insert into public.recording_ratings(recording_id,stars) select id,5 from public.recordings where slug='ready';
    raise exception 'Owner rated';
  exception when insufficient_privilege then null; end;
  begin
    update public.recordings set for_sale=true,price_cents=500 where slug='ready';
    raise exception 'Sale without Pix';
  exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-a300-000000000002"}',true);
do $$ begin
  assert (select count(*)=1 and bool_and(slug='ready') from public.recordings);
  begin
    insert into public.recording_ratings(recording_id,stars) select id,6 from public.recordings;
    raise exception 'Invalid stars';
  exception when check_violation then null; end;
  insert into public.recording_ratings(recording_id,stars) select id,4 from public.recordings;
  assert (select rating_average=4 and rating_count=1 from public.recordings);
end $$;
reset role;
update public.memberships set active_until=now()-interval '1 minute' where user_id='00000000-0000-4000-a300-000000000002';
set local role authenticated;
do $$ begin assert not exists(select from public.recordings); end $$;
reset role;
update public.recordings set published=true where slug='draft' and area_id='00000000-0000-4000-b300-000000000001';
update public.recordings set published=true where slug='draft' and area_id='00000000-0000-4000-b300-000000000001';
do $$ begin
  assert (select count(*)=1 and bool_and(user_id='00000000-0000-4000-a300-000000000003')
    from public.notifications where type='recording_published'
    and metadata->>'areaId'='00000000-0000-4000-b300-000000000001');
end $$;
rollback;
