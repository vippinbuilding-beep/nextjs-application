"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type {
  ApiError,
  RecordingCheckoutResponse,
  RecordingPurchaseStatusResponse,
} from "@/lib/recordings/api-contract";

export type RecordingPixPhase = "idle" | "creating" | "awaiting" | "paid" | "error";

const POLL_INTERVAL_MS = 4000;

interface UseRecordingPixChargeOptions {
  recordingId: string;
  onPaid?: (charge: RecordingCheckoutResponse) => void;
}

/**
 * PIX charge lifecycle for a standalone recording purchase.
 * Calls `POST /api/recordings/[id]/checkout` and polls
 * `GET /api/recordings/purchases/[purchaseId]/status` until paid or expired.
 */
export function useRecordingPixCharge({ recordingId, onPaid }: UseRecordingPixChargeOptions) {
  const [phase, setPhase] = useState<RecordingPixPhase>("idle");
  const [charge, setCharge] = useState<RecordingCheckoutResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onPaidRef = useRef(onPaid);

  useEffect(() => {
    onPaidRef.current = onPaid;
  }, [onPaid]);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => stopPolling, [stopPolling]);

  const start = useCallback(async () => {
    setPhase("creating");
    setError(null);
    try {
      const res = await fetch(`/api/recordings/${recordingId}/checkout`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => null)) as
        | (RecordingCheckoutResponse & Partial<ApiError>)
        | null;
      if (!res.ok || !data?.purchaseId) {
        setError(data?.error ?? "Não foi possível iniciar o pagamento.");
        setPhase("error");
        return;
      }
      setCharge(data);
      setPhase("awaiting");
    } catch {
      setError("Erro ao iniciar o pagamento. Confira sua conexão e tente de novo.");
      setPhase("error");
    }
  }, [recordingId]);

  useEffect(() => {
    if (phase !== "awaiting" || !charge) return;
    const current = charge;

    async function poll() {
      try {
        const res = await fetch(`/api/recordings/purchases/${current.purchaseId}/status`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const body = (await res.json()) as RecordingPurchaseStatusResponse;
        if (body.status === "paid") {
          stopPolling();
          setPhase("paid");
          onPaidRef.current?.(current);
        } else if (body.status === "expired") {
          stopPolling();
          setError("O tempo para pagamento expirou. Gere um novo Pix.");
          setPhase("error");
          setCharge(null);
        }
      } catch {
        // Transient network error; keep polling.
      }
    }

    pollRef.current = setInterval(poll, POLL_INTERVAL_MS);
    return stopPolling;
  }, [phase, charge, stopPolling]);

  const copy = useCallback(async () => {
    if (!charge) return;
    try {
      await navigator.clipboard.writeText(charge.brCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked; QR remains scannable.
    }
  }, [charge]);

  return { phase, charge, error, copied, copy, start };
}
