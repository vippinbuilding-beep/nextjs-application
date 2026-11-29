"use client";

import { useState } from "react";

import GoogleIcon from "@/components/icons/GoogleIcon";
import { useAuth } from "@/components/providers/auth-provider";
import { useCurrentReturnPath } from "@/hooks/use-current-return-path";
import { persistLoginReturnPath } from "@/lib/auth/login-return";
import { Button } from "@vippin/ui/button";
import { Loading } from "@vippin/ui/loading";

/**
 * Step "Conta" for visitors: one Google button, straight back to this checkout.
 * No profile picker here: whoever is buying signs up as a consumer (an existing
 * account keeps its role; the callback only applies `role` on first sign-in).
 */
export function CheckoutLogin({ message }: { message: string }) {
  const { signInWithGoogle } = useAuth();
  const returnPath = useCurrentReturnPath();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignIn() {
    setError(null);
    setLoading(true);
    try {
      persistLoginReturnPath(returnPath);
      await signInWithGoogle({ next: returnPath, role: "consumer" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao entrar com Google.");
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-sm">{message}</p>
      {error && (
        <p className="text-destructive text-sm font-semibold" role="alert">
          {error}
        </p>
      )}
      <Button
        size="lg"
        className="w-full gap-2 sm:w-auto sm:self-start"
        onClick={() => void handleSignIn()}
        disabled={loading}
      >
        {loading ? <Loading /> : <GoogleIcon />}
        {loading ? "Redirecionando..." : "Entrar com Google"}
      </Button>
    </div>
  );
}
