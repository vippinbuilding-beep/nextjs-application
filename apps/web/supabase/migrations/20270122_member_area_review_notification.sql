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
    'creator_new_review',
    'creator_new_subscriber',
    'creator_subscriber_canceled'
  ));

-- Only an actual insert notifies the creator, including concurrent upserts.
create function private.notify_member_area_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications(user_id,type,title,body,href,metadata)
    select a.creator_id,'creator_new_review','Nova avaliação',
      'Sua área ' || a.name || ' recebeu uma avaliação de ' || new.rating || '/5.',
      '/painel/membros',jsonb_build_object('areaId',a.id,'reviewId',new.id)
    from public.member_areas a where a.id=new.area_id;
  return null;
end
$$;
revoke all on function private.notify_member_area_review() from public,anon,authenticated;
create trigger notify_member_area_review after insert on public.member_area_reviews
  for each row execute function private.notify_member_area_review();
notify pgrst, 'reload schema';
