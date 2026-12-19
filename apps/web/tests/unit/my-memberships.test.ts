// Pure view helpers for "Minhas áreas de membros" (redesign 19/12/2026).
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatMembershipCreator,
  formatMembershipPlan,
  getMembershipCardHref,
  getMembershipResubscribeHref,
  getMembershipStatusDisplay,
  getSubscriptionDialogDetails,
} from "@/lib/member-area/my-memberships";

const NOW = new Date("2026-12-19T15:00:00-03:00");

test("hides creator name when it matches the area name", () => {
  assert.equal(formatMembershipCreator("Clube do Lucas", "Clube do Lucas"), null);
  assert.equal(formatMembershipCreator("SME", "  sme  "), null);
  assert.equal(formatMembershipCreator("Área   VIP", "área vip"), null);
  assert.equal(formatMembershipCreator("Clube de Edição", "Lucas Vianna"), "Lucas Vianna");
  assert.equal(formatMembershipCreator("Clube de Edição", "   "), null);
});

test("formats plan label without duplicating Plano", () => {
  assert.equal(formatMembershipPlan("Plano Teste"), "Plano Teste");
  assert.equal(formatMembershipPlan("plano vip"), "plano vip");
  assert.equal(formatMembershipPlan("Plano"), "Plano");
  assert.equal(formatMembershipPlan("Plano-Pro"), "Plano-Pro");
  assert.equal(formatMembershipPlan("Plano: VIP"), "Plano: VIP");
  assert.equal(formatMembershipPlan("Plano/Pro"), "Plano/Pro");
  assert.equal(formatMembershipPlan("VIP"), "Plano VIP");
  assert.equal(formatMembershipPlan("  Básico  "), "Plano Básico");
  assert.equal(formatMembershipPlan("   "), null);
});

test("status display returns separate label and date without middle dot", () => {
  const active = getMembershipStatusDisplay(
    {
      status: "ativa",
      activeUntil: new Date("2027-01-19T23:59:59-03:00"),
      subscription: {
        id: "sub-1",
        paymentMethod: "card",
        interval: "month",
        amountCents: 2990,
        status: "ativa",
        currentPeriodEnd: new Date("2027-01-19T23:59:59-03:00"),
      },
    },
    NOW
  );
  assert.deepEqual(active, {
    label: "Ativa",
    dateText: "Renova em 19/01",
    tone: "active",
    accessExpired: false,
  });
  assert.doesNotMatch(active.label, /·/);
  assert.doesNotMatch(active.dateText ?? "", /·/);

  const annual = getMembershipStatusDisplay(
    {
      status: "ativa",
      activeUntil: new Date("2027-12-19T23:59:59-03:00"),
      subscription: {
        id: "sub-2",
        paymentMethod: "card",
        interval: "year",
        amountCents: 29900,
        status: "ativa",
        currentPeriodEnd: new Date("2027-12-19T23:59:59-03:00"),
      },
    },
    NOW
  );
  assert.equal(annual.dateText, "Renova em 19/12/2027");
});

test("status display handles pending payment using grace period", () => {
  const overdue = getMembershipStatusDisplay(
    {
      status: "inadimplente",
      activeUntil: new Date("2026-12-29T23:59:59-03:00"),
      subscription: {
        id: "sub-3",
        paymentMethod: "card",
        interval: "month",
        amountCents: 2990,
        status: "inadimplente",
        currentPeriodEnd: new Date("2026-12-19T23:59:59-03:00"),
      },
    },
    NOW
  );
  assert.deepEqual(overdue, {
    label: "Pagamento pendente",
    dateText: "Acesso até 29/12",
    tone: "pending",
    accessExpired: false,
  });
});

test("status display distinguishes canceled with active access vs expired access", () => {
  const canceledWithAccess = getMembershipStatusDisplay(
    {
      status: "ativa",
      activeUntil: new Date("2027-01-10T23:59:59-03:00"),
      subscription: {
        id: "sub-4",
        paymentMethod: "pix",
        interval: "month",
        amountCents: 4990,
        status: "cancelada",
        currentPeriodEnd: new Date("2027-01-10T23:59:59-03:00"),
      },
    },
    NOW
  );
  assert.deepEqual(canceledWithAccess, {
    label: "Cancelada",
    dateText: "Acesso até 10/01",
    tone: "muted",
    accessExpired: false,
  });

  const canceledExpired = getMembershipStatusDisplay(
    {
      status: "cancelada",
      activeUntil: new Date("2026-12-10T23:59:59-03:00"),
      subscription: {
        id: "sub-5",
        paymentMethod: "card",
        interval: "month",
        amountCents: 4990,
        status: "cancelada",
        currentPeriodEnd: new Date("2026-12-10T23:59:59-03:00"),
      },
    },
    NOW
  );
  assert.deepEqual(canceledExpired, {
    label: "Cancelada",
    dateText: "Acesso encerrado em 10/12",
    tone: "muted",
    accessExpired: true,
  });

  const canceledNoDate = getMembershipStatusDisplay(
    {
      status: "cancelada",
      subscription: {
        id: "sub-6",
        paymentMethod: "card",
        interval: "month",
        amountCents: 4990,
        status: "cancelada",
      },
    },
    NOW
  );
  assert.deepEqual(canceledNoDate, {
    label: "Cancelada",
    dateText: "Acesso encerrado",
    tone: "muted",
    accessExpired: true,
  });
});

test("status display handles manual memberships without subscription", () => {
  const manualPerpetual = getMembershipStatusDisplay({ status: "ativa" }, NOW);
  assert.deepEqual(manualPerpetual, {
    label: "Ativa",
    dateText: null,
    tone: "active",
    accessExpired: false,
  });

  const manualUntil = getMembershipStatusDisplay(
    { status: "ativa", activeUntil: new Date("2027-01-15T23:59:59-03:00") },
    NOW
  );
  assert.deepEqual(manualUntil, {
    label: "Ativa",
    dateText: "Acesso até 15/01",
    tone: "active",
    accessExpired: false,
  });
});

test("card href goes to area home while active and public page when access expired", () => {
  assert.equal(getMembershipCardHref("sme", false), "/@sme/membros/videos");
  assert.equal(getMembershipCardHref("@sme", false), "/@sme/membros/videos");
  assert.equal(getMembershipCardHref("sme", true), "/@sme/membros");
  assert.equal(getMembershipCardHref(undefined, false), null);
  assert.equal(getMembershipResubscribeHref("@sme"), "/@sme/membros");
  assert.equal(getMembershipResubscribeHref("  "), null);
});

test("subscription dialog details include price, interval, payment method and actions", () => {
  const activeDetails = getSubscriptionDialogDetails(
    {
      id: "sub-1",
      paymentMethod: "card",
      interval: "month",
      amountCents: 2990,
      status: "ativa",
      currentPeriodEnd: new Date("2027-01-19T23:59:59-03:00"),
      cardBrand: "VISA",
      cardLastFour: "4242",
    },
    new Date("2027-01-19T23:59:59-03:00"),
    NOW
  );
  assert.equal(activeDetails.priceLabel, "R$\u00a029,90 por mês");
  assert.equal(activeDetails.intervalLabel, "Mensal");
  assert.deepEqual(activeDetails.dateRow, {
    label: "Próxima cobrança",
    value: "19/01/2027",
  });
  assert.equal(activeDetails.paymentMethodLabel, "Visa final 4242");
  assert.equal(activeDetails.portalActionLabel, "Gerenciar pagamento");
  assert.equal(activeDetails.failureNotice, null);
  assert.equal(activeDetails.canManagePayment, true);
  assert.equal(activeDetails.canCancel, true);
  assert.equal(activeDetails.canResubscribe, false);
  assert.equal(activeDetails.cancelAccessUntilLabel, "19/01/2027");

  const pixOverdueDetails = getSubscriptionDialogDetails(
    {
      id: "sub-2",
      paymentMethod: "pix",
      interval: "year",
      amountCents: 29900,
      status: "inadimplente",
      currentPeriodEnd: new Date("2026-12-19T23:59:59-03:00"),
    },
    new Date("2026-12-29T23:59:59-03:00"),
    NOW
  );
  assert.equal(pixOverdueDetails.intervalLabel, "Anual");
  assert.equal(pixOverdueDetails.paymentMethodLabel, "Pix Automático");
  assert.equal(pixOverdueDetails.portalActionLabel, "Gerenciar pagamento");
  assert.deepEqual(pixOverdueDetails.dateRow, {
    label: "Acesso garantido até",
    value: "29/12/2026",
  });
  assert.ok(pixOverdueDetails.failureNotice?.includes("29/12/2026"));
  assert.equal(pixOverdueDetails.cancelAccessUntilLabel, "29/12/2026");

  const cardFallbackDetails = getSubscriptionDialogDetails(
    {
      id: "sub-3",
      paymentMethod: "card",
      interval: "month",
      amountCents: 1990,
      status: "cancelada",
      currentPeriodEnd: new Date("2026-12-10T23:59:59-03:00"),
    },
    new Date("2026-12-10T23:59:59-03:00"),
    NOW
  );
  assert.equal(cardFallbackDetails.paymentMethodLabel, "Cartão");
  assert.deepEqual(cardFallbackDetails.dateRow, {
    label: "Acesso encerrado em",
    value: "10/12/2026",
  });
  assert.equal(cardFallbackDetails.canManagePayment, true);
  assert.equal(cardFallbackDetails.canCancel, false);
  assert.equal(cardFallbackDetails.canResubscribe, true);

  const activeFallbackCancelEnd = getSubscriptionDialogDetails(
    {
      id: "sub-4",
      paymentMethod: "card",
      interval: "month",
      amountCents: 1990,
      status: "ativa",
    },
    new Date("2027-01-19T01:00:00Z"),
    NOW
  );
  // 2027-01-19T01:00:00Z is 18/01/2027 at 22:00 in America/Sao_Paulo.
  assert.equal(activeFallbackCancelEnd.cancelAccessUntilLabel, "18/01/2027");
});

test("status display uses Encerrada for expirada and respects Sao Paulo timezone", () => {
  const expiredSub = getMembershipStatusDisplay(
    {
      status: "expirada",
      activeUntil: new Date("2026-12-19T01:00:00Z"),
      subscription: {
        id: "sub-exp",
        paymentMethod: "card",
        interval: "month",
        amountCents: 2990,
        status: "expirada",
        currentPeriodEnd: new Date("2026-12-19T01:00:00Z"),
      },
    },
    NOW
  );
  // 2026-12-19T01:00:00Z is 18/12 in America/Sao_Paulo.
  assert.deepEqual(expiredSub, {
    label: "Encerrada",
    dateText: "Acesso encerrado em 18/12",
    tone: "muted",
    accessExpired: true,
  });

  const expiredManual = getMembershipStatusDisplay(
    {
      status: "expirada",
      activeUntil: new Date("2026-12-10T23:59:59-03:00"),
    },
    NOW
  );
  assert.deepEqual(expiredManual, {
    label: "Encerrada",
    dateText: "Acesso encerrado em 10/12",
    tone: "muted",
    accessExpired: true,
  });
});
