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
    'platform_sale',
    'community_mention',
    'community_reply',
    'community_announcement',
    'event_created',
    'event_cancelled',
    'event_reminder_24h',
    'event_reminder_15m',
    'event_recording_ready',
    'recording_published',
    'recording_purchase_confirmed',
    'recording_sale',
    'membership_subscribed',
    'membership_renewed',
    'membership_payment_failed',
    'membership_expired',
    'membership_canceled',
    'membership_refunded',
    'creator_new_subscriber',
    'creator_subscriber_canceled'
  ));

notify pgrst, 'reload schema';

create function private.notify_recording_published() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(user_id,type,title,body,href,metadata)
    select m.user_id,'recording_published','Nova gravação disponível',new.title,
      '/@'||p.slug||'/membros/gravacoes/'||new.slug,
      jsonb_build_object('areaId',new.area_id,'recordingId',new.id)
    from private.event_recipients(new.area_id,null,false) m
    join public.profiles p on p.id=new.creator_id;
  return null;
end $$;
revoke all on function private.notify_recording_published() from public,anon,authenticated;
create trigger recording_published after update of published on public.recordings
  for each row when (new.published and not old.published)
  execute function private.notify_recording_published();

-- Only the winning finalize update emits notifications, in the same transaction.
create function private.notify_recording_purchase() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  recording_title text;
  link text;
  meta jsonb := jsonb_build_object('recordingId',new.recording_id,'recordingPurchaseId',new.id);
begin
  select r.title,'/@'||p.slug||'/gravacoes/'||r.slug into recording_title,link
    from public.recordings r join public.profiles p on p.id=r.creator_id
    where r.id=new.recording_id;
  insert into public.notifications(user_id,type,title,body,href,metadata) values
    (new.buyer_id,'recording_purchase_confirmed','Pagamento confirmado',
      'Você já pode assistir a '||recording_title||'.',link,meta),
    (new.creator_id,'recording_sale','Você vendeu uma gravação',
      recording_title,'/painel/membros/gravacoes/'||new.recording_id,meta);
  return null;
end $$;
revoke all on function private.notify_recording_purchase() from public,anon,authenticated;
create trigger recording_purchase_paid after update of status on public.recording_purchases
  for each row when (new.status='paid' and old.status<>'paid')
  execute function private.notify_recording_purchase();
