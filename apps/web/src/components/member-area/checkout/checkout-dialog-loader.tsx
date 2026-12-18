"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import type { CheckoutDialogProps } from "@/components/member-area/checkout/checkout-dialog";

const CheckoutDialog = dynamic(
  () =>
    import("@/components/member-area/checkout/checkout-dialog").then((mod) => ({
      default: mod.CheckoutDialog,
    })),
  { ssr: false }
);

/**
 * Carrega o modal de checkout sob demanda apenas quando a URL ativa `#participar`,
 * mantendo o Radix Dialog fora do bundle inicial da página pública.
 */
export function CheckoutDialogLoader(props: CheckoutDialogProps) {
  // Começa fechado no servidor e no 1º render do cliente (sem diferença na
  // hidratação); o efeito confere o hash logo depois.
  const [activated, setActivated] = useState(false);

  useEffect(() => {
    if (activated) return;
    function onHashChange() {
      if (window.location.hash === "#participar") {
        setActivated(true);
      }
    }
    onHashChange();
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [activated]);

  if (!activated) return null;

  return <CheckoutDialog {...props} />;
}
