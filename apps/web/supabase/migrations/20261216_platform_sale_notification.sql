-- Notificação `platform_sale`: os donos da Vippin (admin_users com user_id)
-- recebem um aviso in-app de cada venda da plataforma (produto e Me pergunte),
-- que toca o mesmo "plim plim" do criador. Criada só pelo servidor (service
-- role, ver apps/web/src/lib/notifications/owner-sales.ts); a RLS de leitura da
-- tabela já restringe cada linha ao próprio usuário.
--
-- Roda depois de 20261215_community_notifications, que recria a mesma
-- constraint: a lista aqui precisa ter todos os tipos (inclusive os da
-- comunidade), senão um apaga o tipo do outro.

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
    'community_announcement',
    'platform_sale'
  ));

notify pgrst, 'reload schema';
