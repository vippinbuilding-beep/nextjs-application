"use client";

import {
  CalendarDays,
  CircleCheck,
  CreditCard,
  Package,
  PackageCheck,
  PackageOpen,
  Truck,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Button } from "@vippin/ui/button";
import { IconTile, type IconTileTone } from "@vippin/ui/icon-tile";
import { Label } from "@vippin/ui/label";
import { Loading } from "@vippin/ui/loading";
import { Textarea } from "@vippin/ui/textarea";
import { formatBRL } from "@vippin/core/domain/money";
import {
  RETURN_REASON_MAX_LENGTH,
  RETURN_STATUS_LABELS,
  validateReturnReason,
  type ReturnRequestStatus,
} from "@vippin/core/domain/returns";
import type { FulfillmentStatus } from "@vippin/core/models/order";
import { cn } from "@vippin/ui/lib/utils";

interface BuyerOrder {
  orderId: string;
  productTitle: string;
  productHref: string | null;
  fulfillmentStatus: FulfillmentStatus;
  statusLabel: string;
  amountCents: number;
  shippingChargedCents: number;
  serviceName: string | null;
  company: string | null;
  deliveryDays: number | null;
  trackingCode: string | null;
  trackingUrl: string | null;
  paidAt: string | null;
  postedAt: string | null;
  estimatedDeliveryAt: string | null;
  deliveredAt: string | null;
  returnStatus: ReturnRequestStatus | null;
  canRequestReturn: boolean;
  returnWindowEndsAt: string | null;
}

interface Step {
  status: FulfillmentStatus[];
  label: string;
  icon: LucideIcon;
  tone: Exclude<IconTileTone, "muted">;
  /** Cor da linha que chega nesta etapa. */
  line: string;
  /** Fundo da etiqueta de status quando o pedido está nesta etapa. */
  badge: string;
}

const STEPS: Step[] = [
  {
    status: ["awaiting_shipment"],
    label: "Pago",
    icon: CreditCard,
    tone: "violet",
    line: "bg-chart-1/50",
    badge: "bg-chart-1/15",
  },
  {
    status: ["label_ready"],
    label: "Preparando",
    icon: PackageOpen,
    tone: "pink",
    line: "bg-chart-2/50",
    badge: "bg-chart-2/15",
  },
  {
    status: ["posted", "in_transit"],
    label: "A caminho",
    icon: Truck,
    tone: "orange",
    line: "bg-chart-3/60",
    badge: "bg-chart-3/20",
  },
  {
    status: ["delivered", "released"],
    label: "Entregue",
    icon: PackageCheck,
    tone: "green",
    line: "bg-success/50",
    badge: "bg-success/15",
  },
];

function stepIndex(status: FulfillmentStatus): number {
  return STEPS.findIndex((step) => step.status.includes(status));
}

const TIME_ZONE = "America/Sao_Paulo";

function formatDate(value: string | null): string | null {
  if (!value) return null;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: TIME_ZONE,
  }).format(new Date(value));
}

function formatShortDate(value: string | null): string | null {
  if (!value) return null;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    timeZone: TIME_ZONE,
  }).format(new Date(value));
}

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const WEEKDAY_KEYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "10/12 (qui)" no fuso de São Paulo. */
function formatDayWithWeekday(value: string): string {
  const date = new Date(value);
  const day = formatShortDate(value) ?? "";
  const key = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: TIME_ZONE }).format(
    date
  );
  const index = WEEKDAY_KEYS.indexOf(key);
  return index >= 0 ? `${day} (${WEEKDAYS[index]})` : day;
}

/** Previsão de entrega (ou a entrega feita) logo abaixo das etapas. */
function DeliveryEstimate({ item, delivered }: { item: BuyerOrder; delivered: boolean }) {
  if (delivered) {
    if (!item.deliveredAt) return null;
    return (
      <div className="flex items-center gap-3">
        <IconTile icon={CircleCheck} tone="green" size="sm" />
        <p className="text-sm font-semibold">Entregue em {formatDate(item.deliveredAt)}</p>
      </div>
    );
  }
  if (!item.estimatedDeliveryAt) return null;
  const days = item.deliveryDays ?? 0;
  const deadline = `${days} ${days === 1 ? "dia útil" : "dias úteis"}`;
  return (
    <div className="flex items-center gap-3">
      <IconTile icon={CalendarDays} tone="violet" size="sm" />
      <div className="min-w-0">
        <p className="text-sm font-semibold">
          Previsão de entrega: até {formatDayWithWeekday(item.estimatedDeliveryAt)}
        </p>
        <p className="text-muted-foreground text-xs">
          {item.postedAt
            ? `Postado em ${formatShortDate(item.postedAt)}, prazo de ${deadline}`
            : `${deadline} depois da postagem`}
        </p>
      </div>
    </div>
  );
}

/** "Quero devolver" (arrependimento): reason form inside the order card. */
function ReturnRequestBox({
  item,
  onRequested,
}: {
  item: BuyerOrder;
  onRequested: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (item.returnStatus) {
    return (
      <p className="rounded-xl border border-border bg-muted p-3 text-xs font-medium">
        <span className="font-semibold">{RETURN_STATUS_LABELS[item.returnStatus]}.</span>{" "}
        {item.returnStatus === "open"
          ? "A equipe Vippin vai te enviar as instruções para devolver o produto. O reembolso sai no PIX usado na compra."
          : ""}
      </p>
    );
  }
  if (!item.canRequestReturn) return null;

  async function submit() {
    const validation = validateReturnReason(reason);
    if (validation) {
      setError(validation);
      return;
    }
    setError(null);
    setSending(true);
    try {
      const res = await fetch(`/api/orders/${item.orderId}/return`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Não foi possível pedir a devolução.");
      onRequested();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível pedir a devolução.");
    } finally {
      setSending(false);
    }
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">
          Você pode desistir da compra até {formatDate(item.returnWindowEndsAt)}.
        </span>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Quero devolver
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted p-3">
      <Label htmlFor={`return-${item.orderId}`}>Por que você quer devolver?</Label>
      <Textarea
        id={`return-${item.orderId}`}
        value={reason}
        onChange={(e) => setReason(e.target.value.slice(0, RETURN_REASON_MAX_LENGTH))}
        placeholder="Conte o que aconteceu (ex.: desisti da compra, veio diferente do anúncio...)"
        disabled={sending}
        rows={3}
      />
      <p className="text-muted-foreground text-xs">
        O produto precisa voltar sem uso e na embalagem. A equipe Vippin te envia a etiqueta de
        devolução e o valor é reembolsado no PIX usado na compra.
      </p>
      {error && (
        <p className="text-destructive text-xs" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={() => setOpen(false)} disabled={sending}>
          Voltar
        </Button>
        <Button size="sm" onClick={() => void submit()} disabled={sending}>
          {sending ? "Enviando..." : "Pedir devolução"}
        </Button>
      </div>
    </div>
  );
}

/** Buyer "Meus pedidos": physical orders with progress and tracking. */
export function BuyerOrdersList() {
  const [items, setItems] = useState<BuyerOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/orders/physical", { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json()) as { items?: BuyerOrder[]; error?: string };
        if (!res.ok) throw new Error(body.error ?? "Não foi possível carregar seus pedidos.");
        setItems(body.items ?? []);
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  if (error) {
    return (
      <p className="text-destructive text-sm" role="alert">
        {error}
      </p>
    );
  }

  if (!items) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loading />
      </div>
    );
  }

  if (!items.length) {
    return (
      <div className="flex flex-col items-center gap-2 py-6 text-center">
        <span className="flex size-12 items-center justify-center rounded-xl border border-border bg-muted">
          <Package className="size-6" />
        </span>
        <p className="text-muted-foreground text-sm">Você ainda não comprou produtos físicos.</p>
      </div>
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border">
      {items.map((item) => {
        const refunded =
          item.fulfillmentStatus === "refunded" || item.fulfillmentStatus === "refund_pending";
        const current = stepIndex(item.fulfillmentStatus);
        const currentStep = current >= 0 ? STEPS[current] : undefined;
        const showFooter = refunded || Boolean(item.trackingCode || item.trackingUrl);
        return (
          <li key={item.orderId} className="flex flex-col gap-5 py-6 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {item.productHref ? (
                  <Link href={item.productHref} className="font-semibold hover:underline">
                    {item.productTitle}
                  </Link>
                ) : (
                  <p className="font-semibold">{item.productTitle}</p>
                )}
                <p className="text-muted-foreground mt-0.5 text-xs">
                  {formatBRL(item.amountCents)}
                  {item.shippingChargedCents > 0
                    ? ` (frete ${formatBRL(item.shippingChargedCents)})`
                    : " · frete grátis"}
                  {item.paidAt ? ` · pago em ${formatDate(item.paidAt)}` : ""}
                </p>
              </div>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                  refunded || !currentStep ? "bg-muted" : currentStep.badge
                )}
              >
                {item.statusLabel}
              </span>
            </div>

            {!refunded && (
              <ol className="grid grid-cols-4">
                {STEPS.map((step, index) => {
                  const reached = index <= current;
                  const next = STEPS[index + 1];
                  const caption =
                    index === 0
                      ? formatShortDate(item.paidAt)
                      : index === STEPS.length - 1
                        ? formatShortDate(item.deliveredAt)
                        : null;
                  return (
                    <li
                      key={step.label}
                      className="relative flex flex-col items-center gap-2 text-center"
                    >
                      {next && (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute top-[25px] left-[calc(50%+32px)] h-0.5 w-[calc(100%-64px)] rounded-full",
                            index + 1 <= current ? next.line : "bg-border"
                          )}
                        />
                      )}
                      <IconTile
                        icon={step.icon}
                        tone={reached ? step.tone : "muted"}
                        done={reached}
                      />
                      <span
                        className={cn(
                          "text-xs font-semibold",
                          reached ? "text-foreground" : "text-muted-foreground"
                        )}
                      >
                        {step.label}
                        {reached && <span className="sr-only"> (concluído)</span>}
                      </span>
                      {caption && (
                        <span className="text-muted-foreground -mt-1 text-[11px]">{caption}</span>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}

            {!refunded && (
              <DeliveryEstimate item={item} delivered={current === STEPS.length - 1} />
            )}

            {showFooter && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">
                  {refunded
                    ? "Valor devolvido no PIX usado na compra"
                    : item.trackingCode
                      ? `Rastreio ${item.trackingCode}`
                      : null}
                </span>
                {item.trackingUrl && !refunded && (
                  <Button size="sm" variant="outline" asChild>
                    <a href={item.trackingUrl} target="_blank" rel="noopener">
                      Rastrear pedido
                    </a>
                  </Button>
                )}
              </div>
            )}

            <ReturnRequestBox
              item={item}
              onRequested={() =>
                setItems((prev) =>
                  (prev ?? []).map((order) =>
                    order.orderId === item.orderId
                      ? { ...order, returnStatus: "open", canRequestReturn: false }
                      : order
                  )
                )
              }
            />
          </li>
        );
      })}
    </ul>
  );
}
