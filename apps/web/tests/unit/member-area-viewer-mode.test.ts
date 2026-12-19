import assert from "node:assert/strict";
import test from "node:test";

import {
  BUYER_PREVIEW_PARAM,
  BUYER_PREVIEW_VALUE,
  buyerPreviewHref,
  resolveMemberAreaCtaState,
  resolveViewerMode,
} from "@/lib/member-area/viewer-mode";

test("visitor always resolves to visitor mode regardless of query param", () => {
  assert.equal(resolveViewerMode(false, undefined), "visitor");
  assert.equal(resolveViewerMode(false, BUYER_PREVIEW_VALUE), "visitor");
  assert.equal(resolveViewerMode(false, [BUYER_PREVIEW_VALUE, "outro"]), "visitor");
  assert.equal(resolveViewerMode(false, "outro"), "visitor");
});

test("owner resolves to buyer_preview only when param matches comprador", () => {
  assert.equal(resolveViewerMode(true, undefined), "owner");
  assert.equal(resolveViewerMode(true, ""), "owner");
  assert.equal(resolveViewerMode(true, "outro"), "owner");
  assert.equal(resolveViewerMode(true, "COMPRADOR"), "owner");
  assert.equal(resolveViewerMode(true, BUYER_PREVIEW_VALUE), "buyer_preview");
});

test("owner array query param checks only the first element", () => {
  assert.equal(resolveViewerMode(true, [BUYER_PREVIEW_VALUE]), "buyer_preview");
  assert.equal(resolveViewerMode(true, [BUYER_PREVIEW_VALUE, "outro"]), "buyer_preview");
  assert.equal(resolveViewerMode(true, ["outro", BUYER_PREVIEW_VALUE]), "owner");
  assert.equal(resolveViewerMode(true, []), "owner");
});

test("buyerPreviewHref builds the public member area preview URL", () => {
  assert.equal(BUYER_PREVIEW_PARAM, "como");
  assert.equal(BUYER_PREVIEW_VALUE, "comprador");
  assert.equal(buyerPreviewHref("lucas"), "/@lucas/membros?como=comprador");
});

test("resolveMemberAreaCtaState enables buyer CTA and preview-only checkout in buyer_preview, including drafts", () => {
  const base = {
    isMember: false,
    hasPlans: true,
    hasLowestPrice: true,
    canResubscribe: false,
    currentPlanAvailable: false,
  };

  assert.deepEqual(
    resolveMemberAreaCtaState({ ...base, viewerMode: "buyer_preview", isDraft: false }),
    {
      showSubscribeCta: true,
      canStartCheckout: true,
      showMemberShortcuts: false,
      hideCheckoutForDraft: false,
      previewOnlyCheckout: true,
    },
  );

  assert.deepEqual(
    resolveMemberAreaCtaState({ ...base, viewerMode: "buyer_preview", isDraft: true }),
    {
      showSubscribeCta: true,
      canStartCheckout: true,
      showMemberShortcuts: false,
      hideCheckoutForDraft: false,
      previewOnlyCheckout: true,
    },
  );

  assert.deepEqual(
    resolveMemberAreaCtaState({
      ...base,
      viewerMode: "buyer_preview",
      isDraft: true,
      hasPlans: false,
      hasLowestPrice: false,
    }),
    {
      showSubscribeCta: false,
      canStartCheckout: false,
      showMemberShortcuts: false,
      hideCheckoutForDraft: false,
      previewOnlyCheckout: true,
    },
  );
});

test("resolveMemberAreaCtaState preserves owner and visitor rules", () => {
  const base = {
    isMember: false,
    hasPlans: true,
    hasLowestPrice: true,
    canResubscribe: false,
    currentPlanAvailable: false,
  };

  assert.deepEqual(
    resolveMemberAreaCtaState({ ...base, viewerMode: "owner", isDraft: false }),
    {
      showSubscribeCta: false,
      canStartCheckout: false,
      showMemberShortcuts: true,
      hideCheckoutForDraft: false,
      previewOnlyCheckout: false,
    },
  );

  assert.deepEqual(
    resolveMemberAreaCtaState({ ...base, viewerMode: "visitor", isDraft: false }),
    {
      showSubscribeCta: true,
      canStartCheckout: true,
      showMemberShortcuts: false,
      hideCheckoutForDraft: false,
      previewOnlyCheckout: false,
    },
  );

  assert.deepEqual(
    resolveMemberAreaCtaState({ ...base, viewerMode: "visitor", isDraft: true }),
    {
      showSubscribeCta: false,
      canStartCheckout: false,
      showMemberShortcuts: false,
      hideCheckoutForDraft: true,
      previewOnlyCheckout: false,
    },
  );

  assert.deepEqual(
    resolveMemberAreaCtaState({
      ...base,
      viewerMode: "visitor",
      isDraft: false,
      isMember: true,
      canResubscribe: true,
      currentPlanAvailable: true,
    }),
    {
      showSubscribeCta: false,
      canStartCheckout: true,
      showMemberShortcuts: false,
      hideCheckoutForDraft: false,
      previewOnlyCheckout: false,
    },
  );
});
