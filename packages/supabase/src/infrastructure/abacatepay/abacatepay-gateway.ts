import "server-only";

import type {
  CreatePixChargeInput,
  PaymentGateway,
  PixCharge,
  PixChargeStatus,
  PixRefund,
  PixTransfer,
  PixTransferStatus,
  RefundPixChargeInput,
  SendPixInput,
} from "@vippin/core/payments/payment-gateway";
import type { PixKeyType } from "@vippin/core/models/user";
import { AbacatePayClient } from "./abacatepay-client";
import {
  buildDevSimulatedTransferId,
  isAbacatePayDevMode,
} from "./abacatepay-dev";

/**
 * A AbacatePay recusa alguns caracteres tipográficos em `description`/`reason`
 * ("Disallowed character in description: "—" (U+2014)"). Esses textos podem
 * vir do criador (título do produto), então tudo passa por aqui antes de sair:
 * travessões viram "-", aspas curvas viram retas, reticências viram "...",
 * espaços especiais viram espaço comum e emojis/caracteres invisíveis saem.
 * Letras acentuadas ficam.
 */
export function sanitizeAbacateText(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const cleaned = value
    .normalize("NFC")
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/…/g, "...")
    .replace(/[  -   　]/g, " ")
    .replace(/[​-‍⁠︎️﻿]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || undefined;
}

interface AbacateQRCode {
  id: string;
  amount: number;
  status: "PENDING" | "EXPIRED" | "CANCELLED" | "PAID" | "REFUNDED";
  brCode: string;
  brCodeBase64: string;
  expiresAt: string;
}

interface AbacatePixTransaction {
  id: string;
  amount: number;
  status: "PENDING" | "EXPIRED" | "CANCELLED" | "COMPLETE" | "REFUNDED";
}

function mapChargeStatus(status: AbacateQRCode["status"]): PixChargeStatus {
  switch (status) {
    case "PAID":
      return "paid";
    case "EXPIRED":
      return "expired";
    case "CANCELLED":
      return "cancelled";
    case "REFUNDED":
      return "refunded";
    default:
      return "pending";
  }
}

function mapTransferStatus(
  status: AbacatePixTransaction["status"]
): PixTransferStatus {
  switch (status) {
    case "COMPLETE":
      return "complete";
    case "EXPIRED":
      return "expired";
    case "CANCELLED":
      return "cancelled";
    case "REFUNDED":
      return "refunded";
    default:
      return "pending";
  }
}

/**
 * Normalizes a stored PIX key into the format AbacatePay expects. Keys are saved
 * in the profile as the creator typed them (often masked, e.g. "123.456.789-01"
 * or "(11) 99999-9999"); the API wants raw digits for document/phone keys.
 */
function normalizePixKey(key: string, type: PixKeyType): string {
  const trimmed = key.trim();
  switch (type) {
    case "CPF":
    case "CNPJ":
    case "PHONE":
      return trimmed.replace(/\D/g, "");
    case "EMAIL":
      return trimmed.toLowerCase();
    default:
      return trimmed;
  }
}

/**
 * AbacatePay (REST v2) implementation of {@link PaymentGateway}.
 *
 * Server-only: it uses the secret API key and must never reach the browser.
 * We call the REST API directly (instead of the SDK) because the third-party
 * transfer endpoint (`/pix/send`) isn't exposed by the current SDK, and this
 * keeps a single, explicit contract for every call.
 */
export class AbacatePayGateway implements PaymentGateway {
  private readonly client = new AbacatePayClient();

  private request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    return this.client.request<T>(method, path, { body });
  }

  async createPixCharge(input: CreatePixChargeInput): Promise<PixCharge> {
    // The v2 `/transparents/create` body is wrapped in a `data` object
    // (`data.amount`, `data.description`, ...) — unlike `/pix/send`, which is
    // flat. Sending a flat body here yields a validation error from the API.
    const data = await this.request<AbacateQRCode>(
      "POST",
      "/transparents/create",
      {
        // Required by the v2 API at the root level (sibling of `data`). Not
        // documented in the SDK types nor in skills/examples — only checkout
        // create mentions `method`; transparent create needs it too.
        method: "PIX",
        data: {
          amount: input.amountCents,
          expiresIn: input.expiresInSeconds,
          description: sanitizeAbacateText(input.description),
          customer: input.customer,
          metadata: input.metadata,
        },
      }
    );

    return {
      id: data.id,
      status: mapChargeStatus(data.status),
      amountCents: data.amount,
      brCode: data.brCode,
      brCodeBase64: data.brCodeBase64,
      expiresAt: data.expiresAt ? new Date(data.expiresAt) : undefined,
    };
  }

  async getPixChargeStatus(chargeId: string): Promise<PixChargeStatus> {
    const data = await this.request<{ status: AbacateQRCode["status"] }>(
      "GET",
      `/transparents/check?id=${encodeURIComponent(chargeId)}`
    );
    return mapChargeStatus(data.status);
  }

  async refundPixCharge(input: RefundPixChargeInput): Promise<PixRefund> {
    if (isAbacatePayDevMode()) {
      return {
        id: buildDevSimulatedTransferId(`refund-${input.chargeId}`),
      };
    }

    const reason = sanitizeAbacateText(input.reason);
    const data = await this.request<{ refundPublicId: string }>(
      "POST",
      "/transparents/refund",
      {
        id: input.chargeId,
        ...(reason ? { reason } : {}),
      }
    );

    return { id: data.refundPublicId };
  }

  async sendPix(input: SendPixInput): Promise<PixTransfer> {
    // AbacatePay Dev mode supports charge simulation only — `/pix/send` always
    // returns 400 with "Serviço temporariamente indisponível". Fake success so
    // local flows (Me Pergunte repass, refunds, order repass) stay testable.
    if (isAbacatePayDevMode()) {
      return {
        id: buildDevSimulatedTransferId(input.externalId),
        status: "complete",
        amountCents: input.amountCents,
      };
    }

    const data = await this.request<AbacatePixTransaction>("POST", "/pix/send", {
      amount: input.amountCents,
      externalId: input.externalId,
      description: sanitizeAbacateText(input.description),
      pix: {
        key: normalizePixKey(input.pixKey, input.pixKeyType),
        type: input.pixKeyType,
      },
    });

    return {
      id: data.id,
      status: mapTransferStatus(data.status),
      amountCents: data.amount,
    };
  }

  async simulatePixPayment(chargeId: string): Promise<void> {
    await this.request<AbacateQRCode>(
      "POST",
      `/transparents/simulate-payment?id=${encodeURIComponent(chargeId)}`,
      { metadata: {} }
    );
  }
}
