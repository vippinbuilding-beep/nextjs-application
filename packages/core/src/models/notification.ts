export type NotificationType =
  | "ask_me_new_question"
  | "ask_me_answered"
  | "ask_me_refunded"
  | "ask_me_payment_confirmed"
  | "ask_me_deadline_soon"
  | "ask_me_expired"
  | "product_purchase_confirmed"
  | "product_sale"
  | "product_access_granted"
  | "product_free_claim"
  | "product_new_comment"
  | "product_comment_reply"
  | "profile_onboarding_complete"
  | "profile_updated"
  | "pix_transfer_sent"
  | "pix_transfer_failed"
  | "physical_order_paid"
  | "physical_sale"
  | "shipment_deadline_soon"
  | "shipment_label_ready"
  | "shipment_posted"
  | "shipment_delivered"
  | "shipment_problem"
  | "order_released"
  | "order_refunded"
  | "order_return_requested"
  | "community_mention"
  | "community_reply"
  | "community_announcement"
  | "event_created"
  | "event_cancelled"
  | "event_rescheduled"
  | "event_reminder_24h"
  | "event_reminder_15m"
  | "event_recording_ready"
  | "recording_published"
  | "recording_purchase_confirmed"
  | "recording_sale"
  | "membership_subscribed"
  | "membership_renewed"
  | "membership_payment_failed"
  | "membership_expired"
  | "membership_canceled"
  | "membership_refunded"
  | "creator_new_review"
  | "creator_new_subscriber"
  | "creator_subscriber_canceled"
  /** Para os donos da Vippin (admin_users): toda venda da plataforma. */
  | "platform_sale";

export interface AppNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  href?: string;
  metadata: Record<string, unknown>;
  readAt?: Date;
  createdAt: Date;
}
