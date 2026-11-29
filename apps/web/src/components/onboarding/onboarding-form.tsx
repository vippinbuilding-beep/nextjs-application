"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import {
  AvatarPicker,
  persistAvatarSelection,
  type AvatarSelection,
} from "@/components/profile/avatar-picker";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@vippin/ui/button";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { userRepository } from "@vippin/supabase/factories/repository-factory";
import { toast } from "@/lib/toast";

import { OnboardingStep } from "./onboarding-step";
import { ONBOARDING_LIMITS, stripAtSign, validateCreatorProfileStep } from "./validation";
import { INITIAL_ONBOARDING_FORM } from "./types";

/**
 * Onboarding do criador em uma tela: foto (opcional, já vem do Google) e nome
 * público. Ao continuar, o link `/@slug` é gerado e o criador vai direto para o
 * painel. Bio, redes, links e dados para receber ficam para depois: o painel
 * mostra um checklist com o que falta.
 */
export function OnboardingForm({ returnTo = "/" }: { returnTo?: string }) {
  const router = useRouter();
  const { user, refreshUser, signOut } = useAuth();
  const userId = user?.id;

  const [creatorName, setCreatorName] = useState("");
  const [savedCreatorName, setSavedCreatorName] = useState("");
  const [savedSlug, setSavedSlug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [avatarSelection, setAvatarSelection] = useState<AvatarSelection>({ kind: "none" });
  const [profileAvatarPath, setProfileAvatarPath] = useState<string | null>(null);
  const [profileAvatarFromGoogle, setProfileAvatarFromGoogle] = useState(false);

  const handleAvatarChange = useCallback((selection: AvatarSelection) => {
    setAvatarSelection(selection);
  }, []);

  useEffect(() => {
    if (!userId) return;

    const id = userId;
    let cancelled = false;

    async function hydrate() {
      const profile = await userRepository.getById(id);
      if (cancelled) return;

      if (profile) {
        // Quem já começou o cadastro antigo (ou veio de consumidor) já tem um
        // nome para sugerir.
        const name = profile.creatorName ?? profile.consumerName ?? profile.displayName ?? "";
        setCreatorName(stripAtSign(name).slice(0, ONBOARDING_LIMITS.creatorName.max));
        setSavedCreatorName(profile.creatorName ?? "");
        setSavedSlug(profile.slug ?? "");
        setProfileAvatarPath(profile.avatarPath ?? null);
        setProfileAvatarFromGoogle(profile.avatarFromGoogle ?? false);
      }

      setHydrated(true);
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;

    setError(null);

    const name = creatorName.trim();
    const validationError = validateCreatorProfileStep({
      ...INITIAL_ONBOARDING_FORM,
      creatorName: name,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);

    try {
      // Mantém o link de quem já tinha um e não mudou o nome.
      const slug =
        savedSlug && name === savedCreatorName
          ? savedSlug
          : await userRepository.generateUniqueSlug(name);

      await userRepository.update(user.id, {
        creatorName: name,
        slug,
        onboardingCompleted: true,
      });
      await persistAvatarSelection(user.id, avatarSelection);
      await refreshUser();
      toast.success("Sua página está no ar!");
      router.push(returnTo);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erro ao concluir cadastro";
      setError(message);
      toast.error(message);
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    await signOut();
    router.replace("/login");
  }

  if (!hydrated || !user) {
    return null;
  }

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-md">
      <OnboardingStep
        step={1}
        totalSteps={1}
        title="Crie sua página"
        description="Só o seu nome público. O resto você completa depois, no painel."
      >
        <AvatarPicker
          userId={user.id}
          displayName={creatorName || user.displayName || ""}
          avatarPath={profileAvatarPath}
          avatarFromGoogle={profileAvatarFromGoogle}
          onChange={handleAvatarChange}
        />

        <div className="flex flex-col gap-2">
          <Label htmlFor="creatorName">Como você é conhecido?</Label>
          <Input
            id="creatorName"
            type="text"
            placeholder="Seu nome público"
            value={creatorName}
            onChange={(e) => setCreatorName(stripAtSign(e.target.value))}
            minLength={ONBOARDING_LIMITS.creatorName.min}
            maxLength={ONBOARDING_LIMITS.creatorName.max}
            autoFocus
            required
          />
          <p className="text-muted-foreground text-xs">
            Seu link é gerado a partir desse nome. Dá para mudar depois.
          </p>
        </div>

        {error && (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        )}

        <div className="mt-2 flex gap-3">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            onClick={handleSignOut}
            disabled={submitting}
          >
            Sair
          </Button>
          <Button type="submit" className="flex-1" disabled={submitting}>
            {submitting ? "Criando..." : "Criar minha página"}
          </Button>
        </div>
      </OnboardingStep>
    </form>
  );
}
