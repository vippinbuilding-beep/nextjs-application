"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { X } from "lucide-react";

import { cn } from "../lib/utils";
import { DialogOverlay } from "./dialog";

/**
 * Painel lateral (gaveta) sobre o Dialog do Radix: lista de canais no celular,
 * ações de uma mensagem por baixo (toque). Anima em CSS (o Radix espera a
 * saída acabar), e o conteúdo é o filho direto do Portal para não cortar a
 * animação.
 */
const Sheet = DialogPrimitive.Root;
const SheetTrigger = DialogPrimitive.Trigger;
const SheetClose = DialogPrimitive.Close;

type SheetSide = "left" | "right" | "bottom";

const SIDE_STYLES: Record<SheetSide, string> = {
  left: "inset-y-0 left-0 border-r data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left",
  right:
    "inset-y-0 right-0 border-l data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right",
  // Painel de baixo (ações por toque): só sombra, sem borda.
  bottom:
    "inset-x-0 bottom-0 max-h-[85svh] w-full overflow-y-auto rounded-t-3xl data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom",
};

function SheetContent({
  className,
  children,
  side = "left",
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  side?: SheetSide;
  showCloseButton?: boolean;
}) {
  return (
    <DialogPrimitive.Portal data-slot="sheet-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="sheet-content"
        className={cn(
          "bg-background text-foreground fixed z-50 flex w-[min(100%-3rem,22rem)] flex-col border-border shadow-elevated-xl outline-none",
          "data-[state=open]:animate-in data-[state=open]:duration-300 data-[state=open]:ease-spring-soft",
          "data-[state=closed]:animate-out data-[state=closed]:duration-150 data-[state=closed]:ease-in",
          SIDE_STYLES[side],
          className
        )}
        {...props}
      >
        {children}
        {/* Área segura do celular somada ao padding de quem usa (não é sobrescrita). */}
        {side === "bottom" && (
          <div aria-hidden className="h-[env(safe-area-inset-bottom)] shrink-0" />
        )}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="sheet-close"
            className="absolute top-3 right-3 flex size-9 cursor-pointer items-center justify-center rounded-full outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring"
            aria-label="Fechar"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="sheet-title"
      className={cn("text-lg font-semibold", className)}
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

export { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger };
