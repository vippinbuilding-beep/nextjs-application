import "server-only";

const DEFAULT_BASE_URL = "https://api.abacatepay.com/v2";

/**
 * Leituras travadas não seguram a função (e a reserva do webhook) até o
 * limite. Só GET: um POST como `/pix/send` pode ter sido aceito mesmo sem
 * resposta, e tratar o timeout como falha faria pagar duas vezes.
 */
const READ_TIMEOUT_MS = 15_000;

// AbacatePay envelopes every response as { data, error, success }.
type AbacateEnvelope<T> =
  | { data: T; error: null; success: true }
  | { data: null; error: string; success: false };

/**
 * Error returned by the AbacatePay API. Keeps the HTTP status and the API
 * message (e.g. "Subscription not found", which comes as 400, not 404).
 */
export class AbacatePayApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AbacatePayApiError";
    this.status = status;
  }
}

export type QueryParams = Record<string, string | number | boolean | undefined>;

function buildQuery(params: QueryParams | undefined): string {
  if (!params) return "";
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

/**
 * Thin REST v2 client shared by the AbacatePay adapters. Server-only: it uses
 * the secret API key and must never reach the browser.
 */
export class AbacatePayClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor() {
    const apiKey = process.env.ABACATEPAY_API_KEY;
    if (!apiKey) {
      throw new Error(
        "Missing ABACATEPAY_API_KEY environment variable. Set it in your server " +
          "environment (never expose it to the client)."
      );
    }
    this.apiKey = apiKey;
    this.baseUrl = process.env.ABACATEPAY_BASE_URL || DEFAULT_BASE_URL;
  }

  async request<T>(
    method: "GET" | "POST",
    path: string,
    options: { body?: unknown; query?: QueryParams } = {}
  ): Promise<T> {
    const { body, query } = options;
    const response = await fetch(`${this.baseUrl}${path}${buildQuery(query)}`, {
      method,
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
      ...(method === "GET" ? { signal: AbortSignal.timeout(READ_TIMEOUT_MS) } : {}),
    });

    const raw = await response.text();
    let envelope: AbacateEnvelope<T> | null = null;
    try {
      envelope = raw ? (JSON.parse(raw) as AbacateEnvelope<T>) : null;
    } catch {
      envelope = null;
    }

    const apiError =
      envelope && "error" in envelope && envelope.error ? envelope.error : null;

    // The body stream can only be read once — never log `response.json()` before
    // parsing here, or the second read returns empty and we falsely fail on 200.
    if (!response.ok || !envelope || envelope.data === null || envelope.data === undefined || apiError) {
      throw new AbacatePayApiError(
        apiError ?? `AbacatePay request failed (${response.status}).`,
        response.status
      );
    }

    return envelope.data;
  }
}
