// Regras puras das assinaturas da área de membros (sem banco). Cada teste
// trava uma regra que já quebrou ou que uma revisão apontou.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  RENEWAL_GRACE_DAYS,
  SUBSCRIPTION_RETRY_POLICY,
  activeUntilFromPeriodEnd,
  addBillingInterval,
  cancelCauseActor,
  cancellationReversal,
  paymentFailedNotice,
  membershipPaymentText,
  subscriptionCheckoutOptions,
  cancelCauseEndsAccessNow,
  gracePeriodEnd,
  parseCancelledDueTo,
  planProductExternalId,
} from "@vippin/core/domain/member-subscription";
import { hasPayoutDetails } from "@/lib/profile/payout-details";

test("carência cobre toda a janela de novas tentativas da AbacatePay", () => {
  // Bug: 7 dias de carência contra até 8 dias de tentativas; o acesso
  // acabava enquanto ainda havia cobrança em curso.
  const retryWindow = SUBSCRIPTION_RETRY_POLICY.maxRetry * SUBSCRIPTION_RETRY_POLICY.retryEvery;
  assert.ok(RENEWAL_GRACE_DAYS > retryWindow, `${RENEWAL_GRACE_DAYS} > ${retryWindow}`);
  const end = new Date("2027-01-10T02:59:59.999Z");
  assert.equal(gracePeriodEnd(end).getTime() - end.getTime(), RENEWAL_GRACE_DAYS * 86400000);
});

test("fim do período sem hora vai até o fim do dia em São Paulo", () => {
  assert.equal(activeUntilFromPeriodEnd("2027-01-12")?.toISOString(), "2027-01-13T02:59:59.999Z");
  assert.equal(activeUntilFromPeriodEnd("data ruim"), null);
});

test("ciclo de 31 cai no último dia do mês seguinte", () => {
  assert.equal(addBillingInterval(new Date("2027-01-31T12:00:00Z"), "month").toISOString(), "2027-02-28T12:00:00.000Z");
  assert.equal(addBillingInterval(new Date("2027-01-31T12:00:00Z"), "year").toISOString(), "2028-01-31T12:00:00.000Z");
});

test("motivo do cancelamento: reembolso e disputa cortam na hora; lojista e portal não", () => {
  assert.equal(parseCancelledDueTo(null), "merchant");
  assert.equal(parseCancelledDueTo("Cancelada pelo reembolso pedido pelo cliente no portal"), "customer_refund");
  assert.equal(parseCancelledDueTo("Cancelada pelo cliente no portal: caro"), "customer_portal");
  assert.equal(parseCancelledDueTo("max_payment_retries_exceeded"), "max_retries");
  assert.equal(parseCancelledDueTo("dispute_opened"), "dispute");
  assert.ok(cancelCauseEndsAccessNow("customer_refund"));
  assert.ok(cancelCauseEndsAccessNow("dispute"));
  assert.ok(!cancelCauseEndsAccessNow("merchant"));
  assert.ok(!cancelCauseEndsAccessNow("customer_portal"));
  assert.equal(cancelCauseActor("customer_portal"), "membro");
  assert.equal(cancelCauseActor("merchant"), "sistema");
});

test("produto da AbacatePay muda quando o preço muda (externalId inclui o preço)", () => {
  assert.notEqual(planProductExternalId("p", "month", 1990), planProductExternalId("p", "month", 2490));
  assert.notEqual(planProductExternalId("p", "month", 1990), planProductExternalId("p", "year", 1990));
});

test("dados para receber: nome, nascimento e PIX (publicar a área exige)", () => {
  assert.ok(hasPayoutDetails({ name: "Ana Souza", birthDate: "1990-01-01", pixKey: "123.456.789-09" }));
  assert.ok(!hasPayoutDetails({ name: "Ana Souza", birthDate: "1990-01-01", pixKey: " " }));
  assert.ok(!hasPayoutDetails({ name: "", birthDate: "1990-01-01", pixKey: "x" }));
  assert.ok(!hasPayoutDetails(null));
});

test("tirar do ar: contagem de assinaturas que falhou nunca vira zero (pularia a confirmação)", async () => {
  const { liveSubscriptionsFromResponse } = await import("@/lib/member-area/unpublish");
  assert.equal(liveSubscriptionsFromResponse(true, { liveSubscriptions: 3 }), 3);
  assert.equal(liveSubscriptionsFromResponse(true, { liveSubscriptions: 0 }), 0);
  assert.equal(liveSubscriptionsFromResponse(false, { error: "erro" }), null);
  assert.equal(liveSubscriptionsFromResponse(true, null), null);
  assert.equal(liveSubscriptionsFromResponse(true, { liveSubscriptions: "3" }), null);
  assert.equal(liveSubscriptionsFromResponse(true, {}), null);
});

test("texto de quem cancelou: só promete os dias pagos quando eles existem e o plano segue à venda", async () => {
  // Revisão: a página prometia somar dias a quem cancelou em atraso (só
  // carência, nada pago) e a quem tinha o plano desativado (não pode assinar).
  const { resubscribeDescription } = await import("@/lib/member-area/resubscribe-copy");
  const base = { accessUntilLabel: "20/12/2026", currentPlanAvailable: true, hasPaidDaysLeft: true };
  assert.match(resubscribeDescription(base), /até 20\/12\/2026.*dias pagos que faltam são somados/);
  const grace = resubscribeDescription({ ...base, hasPaidDaysLeft: false });
  assert.doesNotMatch(grace, /somados/);
  assert.match(grace, /pode assinar o mesmo plano/);
  const gone = resubscribeDescription({ ...base, currentPlanAvailable: false });
  assert.doesNotMatch(gone, /somados|assinar o mesmo plano/);
  assert.match(gone, /não está mais disponível/);
});

test("recusa do Pix orienta a conferir a autorização e preserva o aviso do cartão", () => {
  // Each notice includes the end of the grace period.
  assert.equal(paymentFailedNotice("pix", "10/01"), "O banco recusou o débito do Pix Automático. Confira a autorização no app do seu banco para não perder o acesso, que vale até 10/01.");
  assert.equal(paymentFailedNotice("card", "10/01"), "A AbacatePay vai tentar de novo nos próximos dias. Atualize o cartão para não perder o acesso, que vale até 10/01.");
});

test("autorização cancelada mantém o período pago sem estorno", () => {
  // Bank cancellation follows the member portal rules.
  const cause = parseCancelledDueTo("pix_automatic_authorization_refused");
  assert.equal(cause, "pix_authorization_refused");
  for (const reason of [cause, "customer_portal"] as const) {
    assert.equal(cancelCauseActor(reason), "membro");
    assert.equal(cancelCauseEndsAccessNow(reason), false);
    assert.equal(cancellationReversal(reason), undefined);
  }
  assert.equal(cancellationReversal("customer_refund"), "refunded");
  assert.equal(cancellationReversal("dispute"), "disputed");
});

test("Minhas assinaturas mostra Pix mesmo com dados antigos de cartão", () => {
  // Pix never offers a card change, even when overdue.
  const pix = { paymentMethod: "pix", status: "inadimplente", cardBrand: "VISA", cardLastFour: "1234" } as const;
  const message = "O banco recusou o último débito. Confira a autorização do Pix Automático no app do seu banco";
  assert.deepEqual(membershipPaymentText(pix, "10/01"), {
    label: "Pix Automático", action: "Gerenciar pagamento", failure: message + "; seu acesso vale até 10/01.",
  });
  assert.equal(membershipPaymentText(pix).failure, message + ".");
  assert.equal(membershipPaymentText({ ...pix, status: "ativa" }).action, "Gerenciar pagamento");
  const card = membershipPaymentText({ ...pix, paymentMethod: "card" });
  assert.equal(card.label, "Visa final 1234");
  assert.equal(card.action, "Trocar cartão");
});

test("checkout Pix deixa novas tentativas para o banco", () => {
  // Installments and provider retries apply only to cards.
  assert.deepEqual(subscriptionCheckoutOptions("pix"), { methods: ["pix"] });
  assert.deepEqual(subscriptionCheckoutOptions("card"), {
    methods: ["card"], maxInstallments: 1, retryPolicy: SUBSCRIPTION_RETRY_POLICY,
  });
});
