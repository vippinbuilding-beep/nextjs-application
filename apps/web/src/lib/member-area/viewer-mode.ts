export type MemberAreaViewerMode = "visitor" | "owner" | "buyer_preview";

export const BUYER_PREVIEW_PARAM = "como";
export const BUYER_PREVIEW_VALUE = "comprador";

/** Only the owner enters buyer preview; for anyone else the param is ignored. */
export function resolveViewerMode(
  isOwner: boolean,
  param: string | string[] | undefined,
): MemberAreaViewerMode {
  if (!isOwner) return "visitor";
  const value = Array.isArray(param) ? param[0] : param;
  return value === BUYER_PREVIEW_VALUE ? "buyer_preview" : "owner";
}

/** Public member area URL with the owner buyer-preview query parameter. */
export function buyerPreviewHref(creatorSlug: string): string {
  return `/@${creatorSlug}/membros?${BUYER_PREVIEW_PARAM}=${BUYER_PREVIEW_VALUE}`;
}

export interface MemberAreaCtaStateInput {
  viewerMode: MemberAreaViewerMode;
  isMember: boolean;
  isDraft: boolean;
  hasPlans: boolean;
  hasLowestPrice: boolean;
  canResubscribe: boolean;
  currentPlanAvailable: boolean;
}

export interface MemberAreaCtaState {
  showSubscribeCta: boolean;
  canStartCheckout: boolean;
  showMemberShortcuts: boolean;
  hideCheckoutForDraft: boolean;
  previewOnlyCheckout: boolean;
}

/** Resolves CTA, checkout, and member-shortcut visibility across viewer modes. */
export function resolveMemberAreaCtaState(
  input: MemberAreaCtaStateInput,
): MemberAreaCtaState {
  const isOwnerView = input.viewerMode === "owner";
  const isBuyerPreview = input.viewerMode === "buyer_preview";
  const hideCheckoutForDraft = input.isDraft && !isBuyerPreview;

  const showSubscribeCta =
    !input.isMember &&
    !isOwnerView &&
    !hideCheckoutForDraft &&
    input.hasLowestPrice;

  const canStartCheckout =
    !hideCheckoutForDraft &&
    !isOwnerView &&
    input.hasPlans &&
    (showSubscribeCta || (input.canResubscribe && input.currentPlanAvailable));

  const showMemberShortcuts =
    isOwnerView || (input.isMember && !input.canResubscribe);

  return {
    showSubscribeCta,
    canStartCheckout,
    showMemberShortcuts,
    hideCheckoutForDraft,
    previewOnlyCheckout: isBuyerPreview,
  };
}
