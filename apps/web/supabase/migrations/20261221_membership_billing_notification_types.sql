-- Notificações das assinaturas da área de membros (issue #25, PR 7).
--
-- Tipos novos:
--   `membership_subscribed`        membro: assinatura confirmada (1º pagamento);
--   `membership_renewed`           membro: ciclo renovado;
--   `membership_payment_failed`    membro: a cobrança falhou, atualizar pagamento;
--   `membership_expired`           membro: o acesso acabou;
--   `membership_canceled`          membro: assinatura cancelada;
--   `membership_refunded`          membro: cobrança estornada;
--   `creator_new_subscriber`       criador: novo assinante;
--   `creator_subscriber_canceled`  criador: assinante cancelou.
--
-- A lista do CHECK é sempre a completa.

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
