-- "Gravações" virou "Vídeos" na interface: rotas `/videos`, avisos com o nome
-- novo e `videos` reservado como slug de produto. `gravacoes` segue reservado
-- porque o next.config.mjs redireciona os links antigos.

alter table public.products drop constraint products_slug_not_reserved;
alter table public.products add constraint products_slug_not_reserved
  check (slug not in ('membros','eventos','videos','gravacoes')) not valid;

create or replace function public.claim_recording_slug(p_area_id uuid,p_title text) returns text
language plpgsql set search_path='' as $$
declare
  base text := trim(both '-' from left(regexp_replace(lower(normalize(p_title,NFD)), '[^a-z0-9]+','-','g'),70));
  candidate text;
  suffix integer := 1;
begin
  if not exists(select from public.member_areas where id=p_area_id and creator_id=auth.uid())
    then raise insufficient_privilege; end if;
  if base='' then base:='video'; end if;
  candidate:=base;
  while exists(select from public.recordings where area_id=p_area_id and slug=candidate) loop
    suffix:=suffix+1;
    candidate:=base||'-'||suffix;
  end loop;
  return candidate;
end $$;

create or replace function private.notify_recording_published() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(user_id,type,title,body,href,metadata)
    select m.user_id,'recording_published','Novo vídeo disponível',new.title,
      '/@'||p.slug||'/membros/videos/'||new.slug,
      jsonb_build_object('areaId',new.area_id,'recordingId',new.id)
    from private.event_recipients(new.area_id,null,false) m
    join public.profiles p on p.id=new.creator_id;
  return null;
end $$;

create or replace function private.notify_recording_purchase() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  recording_title text;
  link text;
  meta jsonb := jsonb_build_object('recordingId',new.recording_id,'recordingPurchaseId',new.id);
begin
  select r.title,'/@'||p.slug||'/videos/'||r.slug into recording_title,link
    from public.recordings r join public.profiles p on p.id=r.creator_id
    where r.id=new.recording_id;
  insert into public.notifications(user_id,type,title,body,href,metadata) values
    (new.buyer_id,'recording_purchase_confirmed','Pagamento confirmado',
      'Você já pode assistir a '||recording_title||'.',link,meta),
    (new.creator_id,'recording_sale','Você vendeu um vídeo',
      recording_title,'/painel/membros/videos/'||new.recording_id,meta);
  return null;
end $$;

-- Avisos já enviados apontam direto para a rota nova (sem passar pelo redirect).
update public.notifications
  set href=replace(replace(href,'/membros/gravacoes/','/membros/videos/'),'/gravacoes/','/videos/')
  where type in ('recording_published','recording_purchase_confirmed','recording_sale')
    and href like '%/gravacoes/%';
