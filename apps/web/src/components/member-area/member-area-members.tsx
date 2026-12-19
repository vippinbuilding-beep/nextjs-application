"use client";

import { RotateCcw, UserPlus, UserX, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { UserAvatar } from "@/components/ui/user-avatar";
import { formatDateTime } from "@/lib/community/format";
import { toast } from "@/lib/toast";
import { COMMUNITY_MUTE_FOREVER_YEARS, isMutedNow } from "@vippin/core/domain/community";
import {
  isMembershipActive,
  membershipStatusGrantsAccess,
  parseMemberIdentifier,
} from "@vippin/core/domain/member-area";
import type { MemberAreaMember, MemberPlan } from "@vippin/core/models/member-area";
import { memberAreaRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { Section } from "@vippin/ui/page-shell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@vippin/ui/select";
import { cn } from "@vippin/ui/lib/utils";

interface MemberAreaMembersProps {
  plans: MemberPlan[];
}

type Filter = "ativa" | "outros";

const STATUS_LABELS: Record<MemberAreaMember["status"], string> = {
  ativa: "Ativo",
  inadimplente: "Pagamento em atraso",
  cancelada: "Removido",
  expirada: "Expirado",
};

export function MemberAreaMembers({ plans }: MemberAreaMembersProps) {
  const activePlans = plans.filter((plan) => plan.isActive);
  const [members, setMembers] = useState<MemberAreaMember[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("ativa");

  const load = useCallback(async () => {
    try {
      setMembers(await memberAreaRepository.listMembers());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Não foi possível carregar os membros.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = (members ?? []).filter((member) =>
    filter === "ativa" ? isMembershipActive(member) : !isMembershipActive(member)
  );
  const activeCount = (members ?? []).filter((member) => isMembershipActive(member)).length;
  const inactiveCount = (members ?? []).length - activeCount;

  return (
    <Section
      title="Membros"
      description="Quem assina entra sozinho. Você também pode adicionar alguém sem cobrança pelo e-mail da conta na Vippin ou pelo @."
    >
      {activePlans.length === 0 ? (
        <p className="text-muted-foreground">Crie um plano para adicionar membros.</p>
      ) : (
        <AddMemberForm plans={activePlans} onAdded={load} />
      )}

      <div className="flex flex-col gap-4">
        <div role="tablist" aria-label="Filtrar membros" className="flex gap-2">
          <FilterButton active={filter === "ativa"} onClick={() => setFilter("ativa")}>
            Ativos ({activeCount})
          </FilterButton>
          <FilterButton active={filter === "outros"} onClick={() => setFilter("outros")}>
            Inativos ({inactiveCount})
          </FilterButton>
        </div>

        {loadError ? (
          <p className="text-destructive text-sm" role="alert">
            {loadError}
          </p>
        ) : members === null ? (
          <p className="text-muted-foreground text-sm">Carregando membros...</p>
        ) : visible.length === 0 ? (
          <p className="text-muted-foreground">
            {filter === "ativa" ? "Nenhum membro ainda." : "Nenhum membro inativo."}
          </p>
        ) : (
          <Card variant="outline" className="gap-0 py-0">
            <ul className="divide-border divide-y">
              {visible.map((member) => (
                <MemberRow
                  key={member.id}
                  member={member}
                  plans={activePlans}
                  onChanged={load}
                />
              ))}
            </ul>
          </Card>
        )}
      </div>
    </Section>
  );
}

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "interactive-press rounded-full px-4 py-2 text-sm font-medium transition-colors",
        active
          ? "bg-secondary text-secondary-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

function AddMemberForm({
  plans,
  onAdded,
}: {
  plans: MemberPlan[];
  onAdded: () => Promise<void>;
}) {
  const [identifier, setIdentifier] = useState("");
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Se o plano escolhido for arquivado, volta para o primeiro ativo.
  useEffect(() => {
    if (!plans.some((plan) => plan.id === planId)) {
      setPlanId(plans[0]?.id ?? "");
    }
  }, [plans, planId]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;

    if (!parseMemberIdentifier(identifier)) {
      setError("Informe um e-mail ou um @ válido.");
      return;
    }
    if (!planId) {
      setError("Escolha um plano.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const member = await memberAreaRepository.addMember({ identifier, planId });
      setIdentifier("");
      toast.success(`${member.user.name} agora é membro.`);
      await onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível adicionar o membro.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] sm:items-end">
        <div className="flex flex-col gap-2">
          <Label htmlFor="member-identifier">E-mail ou @</Label>
          <Input
            id="member-identifier"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="nome@email.com ou @fulano"
            autoComplete="off"
            disabled={submitting}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="member-plan">Plano</Label>
          <Select value={planId} onValueChange={setPlanId} disabled={submitting}>
            <SelectTrigger id="member-plan">
              <SelectValue placeholder="Escolha" />
            </SelectTrigger>
            <SelectContent>
              {plans.map((plan) => (
                <SelectItem key={plan.id} value={plan.id}>
                  {plan.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" variant="secondary" disabled={submitting}>
          <UserPlus className="size-4" />
          {submitting ? "Adicionando..." : "Adicionar"}
        </Button>
      </div>
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function MemberRow({
  member,
  plans,
  onChanged,
}: {
  member: MemberAreaMember;
  plans: MemberPlan[];
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const confirmTimer = useRef<number | null>(null);
  const isActive = isMembershipActive(member);
  const planInList = plans.some((plan) => plan.id === member.planId);

  useEffect(
    () => () => {
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    },
    []
  );

  async function handleRemove() {
    if (!confirming) {
      setConfirming(true);
      confirmTimer.current = window.setTimeout(() => setConfirming(false), 4000);
      return;
    }
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    setBusy(true);
    try {
      await memberAreaRepository.removeMember(member.id);
      toast.success(`${member.user.name} não tem mais acesso.`);
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível remover o membro.");
      setBusy(false);
      setConfirming(false);
    }
  }

  async function handleReactivate() {
    setBusy(true);
    try {
      await memberAreaRepository.reactivateMember(member.id);
      toast.success(`${member.user.name} tem acesso de novo.`);
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível devolver o acesso.");
      setBusy(false);
    }
  }

  async function handleUnmute() {
    setBusy(true);
    try {
      await memberAreaRepository.setMemberMute(member.id, null);
      toast.success(`${member.user.name} pode publicar de novo.`);
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível tirar o silêncio.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePlanChange(planId: string) {
    if (planId === member.planId) return;
    setBusy(true);
    try {
      await memberAreaRepository.changeMemberPlan(member.id, planId);
      toast.success("Plano alterado.");
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível trocar o plano.");
    } finally {
      setBusy(false);
    }
  }

  const secondary = member.user.slug ? `@${member.user.slug}` : member.user.maskedEmail;
  const muted = isActive && isMutedNow(member.mutedUntil);
  // "Até eu desfazer" grava uma data décadas à frente.
  const mutedForever =
    muted &&
    member.mutedUntil!.getFullYear() - new Date().getFullYear() > COMMUNITY_MUTE_FOREVER_YEARS / 2;

  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <UserAvatar
          userId={member.user.id}
          name={member.user.name}
          avatarPath={member.user.avatarPath}
          avatarUrl={member.user.avatarUrl}
          size="md"
          className="shrink-0"
        />
        <div className="min-w-0">
          <p className="truncate font-medium">{member.user.name}</p>
          {secondary && <p className="text-muted-foreground truncate text-sm">{secondary}</p>}
          {member.source === "subscription" && (
            <p
              className={cn(
                "text-sm",
                member.status === "inadimplente" ? "text-destructive" : "text-muted-foreground"
              )}
            >
              {member.status === "inadimplente" ? "Assinante com pagamento em atraso" : "Assinante"}
            </p>
          )}
          {muted && (
            <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-sm">
              <span>
                {mutedForever
                  ? "Silenciado na comunidade"
                  : `Silenciado até ${formatDateTime(member.mutedUntil!)}`}
              </span>
              <button
                type="button"
                onClick={() => void handleUnmute()}
                disabled={busy}
                className="text-link inline-flex items-center gap-1 font-medium hover:underline"
              >
                <Volume2 className="size-3.5" aria-hidden />
                Tirar silêncio
              </button>
            </p>
          )}
        </div>
      </div>

      {isActive ? (
        <div className="flex items-center gap-2">
          {member.source === "subscription" ? (
            <p className="text-muted-foreground w-44 truncate text-sm" title="O plano segue a assinatura">
              {member.planName} (assinatura)
            </p>
          ) : (
          <Select
            value={planInList ? member.planId : undefined}
            onValueChange={(value) => void handlePlanChange(value)}
            disabled={busy}
          >
            <SelectTrigger size="sm" className="w-44" aria-label={`Plano de ${member.user.name}`}>
              <SelectValue placeholder={member.planName} />
            </SelectTrigger>
            <SelectContent>
              {plans.map((plan) => (
                <SelectItem key={plan.id} value={plan.id}>
                  {plan.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          )}
          <Button
            type="button"
            size="sm"
            variant={confirming ? "destructive" : "ghost"}
            onClick={() => void handleRemove()}
            disabled={busy}
            aria-label={confirming ? undefined : `Remover ${member.user.name}`}
          >
            <UserX className="size-4" />
            {confirming
              ? member.source === "subscription"
                ? "Cancelar assinatura e remover"
                : "Confirmar"
              : "Remover"}
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <p className="text-muted-foreground text-sm">
            {membershipStatusGrantsAccess(member.status)
              ? "Expirado"
              : STATUS_LABELS[member.status]}
            , {member.planName}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void handleReactivate()}
            disabled={busy || !planInList}
            title={planInList ? undefined : "O plano dessa pessoa foi arquivado"}
          >
            <RotateCcw className="size-4" />
            Devolver acesso
          </Button>
        </div>
      )}
    </li>
  );
}
