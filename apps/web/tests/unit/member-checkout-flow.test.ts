import assert from "node:assert/strict";
import test from "node:test";

import {
  buildSubscribeRequest,
  checkoutStepAfterSubmit,
  formatCheckoutSummary,
  resolveCheckoutPrimaryAction,
} from "@/lib/member-area/checkout-flow";
import { EMPTY_ADDRESS, type AddressFormValue } from "@/lib/shipping/address-form";

const VALID_ADDRESS: AddressFormValue = {
  name: "  João Silva  ",
  document: "390.533.447-05",
  phone: "(11) 99999-9999",
  postalCode: "01310-100",
  street: " Av. Paulista ",
  number: " 1000 ",
  complement: " Apto 1 ",
  district: " Bela Vista ",
  city: " São Paulo ",
  state: "sp",
};

test("checkoutStepAfterSubmit advances logged-in users and preview creators to billing", () => {
  assert.equal(
    checkoutStepAfterSubmit({
      step: "plan",
      loggedIn: true,
      previewOnly: false,
      planDisabled: false,
    }),
    "billing",
  );
  assert.equal(
    checkoutStepAfterSubmit({
      step: "plan",
      loggedIn: false,
      previewOnly: true,
      planDisabled: false,
    }),
    "billing",
  );
  assert.equal(
    checkoutStepAfterSubmit({
      step: "plan",
      loggedIn: false,
      previewOnly: false,
      planDisabled: false,
    }),
    "plan",
  );
  assert.equal(
    checkoutStepAfterSubmit({
      step: "plan",
      loggedIn: true,
      previewOnly: false,
      planDisabled: true,
    }),
    "plan",
  );
  assert.equal(
    checkoutStepAfterSubmit({
      step: "billing",
      loggedIn: true,
      previewOnly: false,
      planDisabled: false,
    }),
    "billing",
  );
});

test("buildSubscribeRequest normalizes billing fields and never includes email", () => {
  const result = buildSubscribeRequest("month", "pix", VALID_ADDRESS);
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.deepEqual(result.body, {
    interval: "month",
    method: "pix",
    billing: {
      name: "João Silva",
      document: "39053344705",
      phone: "11999999999",
      postalCode: "01310100",
      street: "Av. Paulista",
      number: "1000",
      complement: "Apto 1",
      district: "Bela Vista",
      city: "São Paulo",
      state: "SP",
    },
  });
  assert.equal("email" in result.body.billing, false);
});

test("buildSubscribeRequest accepts CNPJ and omits blank complement from serialized JSON", () => {
  const result = buildSubscribeRequest("year", "pix", {
    ...VALID_ADDRESS,
    document: "11.222.333/0001-81",
    complement: "   ",
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.equal(result.body.interval, "year");
  assert.equal(result.body.method, "pix");
  assert.equal(result.body.billing.document, "11222333000181");
  assert.equal(result.body.billing.complement, undefined);

  const serialized = JSON.parse(JSON.stringify(result.body)) as {
    billing: Record<string, unknown>;
  };
  assert.equal("complement" in serialized.billing, false);
});

test("buildSubscribeRequest rejects invalid billing fields with the expected pt-BR errors", () => {
  const cases: Array<[Partial<AddressFormValue>, string]> = [
    [EMPTY_ADDRESS, "Informe o nome completo."],
    [{ document: "111.111.111-11" }, "CPF ou CNPJ inválido."],
    [{ phone: "1199" }, "Telefone inválido (DDD + número)."],
    [{ postalCode: "01310" }, "CEP inválido."],
    [{ street: "A" }, "Informe a rua."],
    [{ number: "   " }, "Informe o número (ou S/N)."],
    [{ district: "" }, "Informe o bairro."],
    [{ city: "X" }, "Informe a cidade."],
    [{ state: "XX" }, "Informe a UF."],
  ];

  for (const [patch, expectedError] of cases) {
    const result = buildSubscribeRequest("month", "pix", {
      ...VALID_ADDRESS,
      ...patch,
    });
    assert.deepEqual(result, { ok: false, error: expectedError });
  }
});

test("formatCheckoutSummary formats plan, billing interval, price, and payment method", () => {
  const plan = { name: "Clube Pro", monthlyCents: 4990, annualCents: 47880 };

  const monthlyCard = formatCheckoutSummary(plan, "month", "card");
  assert.equal(monthlyCard.planName, "Clube Pro");
  assert.equal(monthlyCard.intervalLabel, "Mensal");
  assert.equal(monthlyCard.methodLabel, "Cartão de crédito");
  assert.match(monthlyCard.priceLabel, /^R\$\s49,90\/mês$/);

  const annualPix = formatCheckoutSummary(plan, "year", "pix");
  assert.equal(annualPix.intervalLabel, "Anual");
  assert.equal(annualPix.methodLabel, "Pix Automático");
  assert.match(annualPix.priceLabel, /^R\$\s478,80\/ano$/);

  const fallbackMonthly = formatCheckoutSummary(
    { ...plan, annualCents: null },
    "year",
    "card",
  );
  assert.equal(fallbackMonthly.intervalLabel, "Mensal");
  assert.match(fallbackMonthly.priceLabel, /^R\$\s49,90\/mês$/);
});

test("resolveCheckoutPrimaryAction returns the right CTA for each step and viewer state", () => {
  assert.deepEqual(
    resolveCheckoutPrimaryAction({
      step: "plan",
      loggedIn: false,
      previewOnly: false,
      pending: false,
      planDisabled: false,
    }),
    { kind: "login", label: "Entrar para participar", disabled: false },
  );

  assert.deepEqual(
    resolveCheckoutPrimaryAction({
      step: "plan",
      loggedIn: true,
      previewOnly: false,
      pending: false,
      planDisabled: false,
    }),
    { kind: "continue", label: "Continuar", disabled: false },
  );

  assert.deepEqual(
    resolveCheckoutPrimaryAction({
      step: "plan",
      loggedIn: true,
      previewOnly: true,
      pending: false,
      planDisabled: false,
    }),
    { kind: "continue", label: "Continuar", disabled: false },
  );

  assert.deepEqual(
    resolveCheckoutPrimaryAction({
      step: "billing",
      loggedIn: true,
      previewOnly: true,
      pending: false,
      planDisabled: false,
    }),
    { kind: "preview", label: "Isso é uma prévia", disabled: true },
  );

  assert.deepEqual(
    resolveCheckoutPrimaryAction({
      step: "billing",
      loggedIn: true,
      previewOnly: false,
      pending: false,
      planDisabled: false,
    }),
    { kind: "submit", label: "Ir para o pagamento", disabled: false },
  );

  assert.deepEqual(
    resolveCheckoutPrimaryAction({
      step: "billing",
      loggedIn: true,
      previewOnly: false,
      pending: true,
      planDisabled: false,
    }),
    { kind: "submit", label: "Abrindo pagamento...", disabled: true },
  );
});

test("buildSubscribeRequest no cartão manda só nome, documento e telefone", () => {
  // Bug: no cartão a AbacatePay pede o endereço de novo; não pedimos duas vezes.
  const result = buildSubscribeRequest("month", "card", { ...EMPTY_ADDRESS, name: "João Silva", document: "390.533.447-05", phone: "(11) 99999-9999" });
  assert.deepEqual(result, {
    ok: true,
    body: { interval: "month", method: "card", billing: { name: "João Silva", document: "39053344705", phone: "11999999999" } },
  });
  assert.deepEqual(buildSubscribeRequest("month", "pix", { ...EMPTY_ADDRESS, name: "João Silva", document: "390.533.447-05", phone: "(11) 99999-9999" }), { ok: false, error: "CEP inválido." });
});
