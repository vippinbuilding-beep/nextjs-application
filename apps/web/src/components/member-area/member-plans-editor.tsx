"use client";

import { Archive, ArchiveRestore, Pencil, Plus } from "lucide-react";
import { useState } from "react";

import { toast } from "@/lib/toast";
import { formatBRL } from "@vippin/core/domain/money";
import {
  MEMBER_PLAN_ANNUAL_LIMITS,
  MEMBER_PLAN_LIMITS,
  annualSavingsPercent,
  validateMemberPlanAnnualPrice,
  validateMemberPlanName,
  validateMemberPlanPrice,
} from "@vippin/core/domain/member-area";
import type { MemberPlan } from "@vippin/core/models/member-area";
import { memberAreaRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@vippin/ui/dialog";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { Section } from "@vippin/ui/page-shell";
import { PriceInput } from "@vippin/ui/price-input";
import { Textarea } from "@vippin/ui/textarea";

interface MemberPlansEditorProps {
  areaId: string;
  plans: MemberPlan[];
  onChange: () => Promise<void> | void;
}

/**
 * `key` muda a cada abertura (formulário limpo) mas não ao fechar, para o
 * Radix terminar a animação de saída com o conteúdo de antes.
 */
type DialogState = { open: boolean; plan: MemberPlan | null; key: number };

export function MemberPlansEditor({ areaId, plans, onChange }: MemberPlansEditorProps) {
  const [dialog, setDialog] = useState<DialogState>({ open: false, plan: null, key: 0 });
  const openDialog = (plan: MemberPlan | null) =>
    setDialog((current) => ({ open: true, plan, key: current.key + 1 }));
  const closeDialog = () => setDialog((current) => ({ ...current, open: false }));
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);

  const activePlans = plans.filter((plan) => plan.isActive);
  const archivedPlans = plans.filter((plan) => !plan.isActive);
  const canCreate = activePlans.length < MEMBER_PLAN_LIMITS.maxActivePlans;

  async function toggleActive(plan: MemberPlan) {
    setBusyPlanId(plan.id);
    try {
      await memberAreaRepository.setPlanActive(plan.id, !plan.isActive);
      await onChange();
      toast.success(plan.isActive ? "Plano arquivado." : "Plano reativado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível alterar o plano.");
    } finally {
      setBusyPlanId(null);
    }
  }

  return (
    <Section
      title="Planos"
      description="Cada plano tem um preço mensal e, se quiser, um anual. O membro assina no cartão e a cobrança se renova sozinha."
      action={
        <Button
          type="button"
          variant="outline"
          onClick={() => openDialog(null)}
          disabled={!canCreate}
        >
          <Plus className="size-4" />
          Novo plano
        </Button>
      }
    >
      {activePlans.length === 0 ? (
        <p className="text-muted-foreground">
          Nenhum plano ainda. Crie pelo menos um para publicar a área.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {activePlans.map((plan) => (
            <li key={plan.id}>
              <PlanItem
                plan={plan}
                busy={busyPlanId === plan.id}
                onEdit={() => openDialog(plan)}
                onToggleActive={() => void toggleActive(plan)}
              />
            </li>
          ))}
        </ul>
      )}

      {!canCreate && (
        <p className="text-muted-foreground text-sm">
          Você chegou ao limite de {MEMBER_PLAN_LIMITS.maxActivePlans} planos ativos. Arquive um
          para criar outro.
        </p>
      )}

      {archivedPlans.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-muted-foreground text-sm font-medium">Arquivados</h3>
          <ul className="divide-border flex flex-col divide-y border-y border-border">
            {archivedPlans.map((plan) => (
              <li key={plan.id} className="flex items-center justify-between gap-4 py-3">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{plan.name}</span>
                  <span className="text-muted-foreground text-sm">
                    {formatBRL(plan.priceCents)} por mês
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void toggleActive(plan)}
                  disabled={busyPlanId === plan.id || !canCreate}
                >
                  <ArchiveRestore className="size-4" />
                  Reativar
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <PlanDialog
        key={dialog.key}
        areaId={areaId}
        open={dialog.open}
        editing={dialog.plan}
        onClose={closeDialog}
        onSaved={async () => {
          closeDialog();
          await onChange();
        }}
      />
    </Section>
  );
}

function PlanItem({
  plan,
  busy,
  onEdit,
  onToggleActive,
}: {
  plan: MemberPlan;
  busy: boolean;
  onEdit: () => void;
  onToggleActive: () => void;
}) {
  return (
    <div className="bg-card shadow-surface flex h-full flex-col gap-4 rounded-3xl p-6">
      <div className="flex flex-col gap-1">
        <p className="text-lg font-semibold">{plan.name}</p>
        <p className="text-2xl font-semibold tracking-tight">
          {formatBRL(plan.priceCents)}
          <span className="text-muted-foreground text-base font-normal"> por mês</span>
        </p>
        {plan.annualPriceCents != null && (
          <p className="text-muted-foreground text-sm">
            ou {formatBRL(plan.annualPriceCents)} por ano
          </p>
        )}
      </div>
      {plan.benefits && (
        <p className="text-muted-foreground whitespace-pre-line text-sm">{plan.benefits}</p>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onEdit} disabled={busy}>
          <Pencil className="size-4" />
          Editar
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onToggleActive} disabled={busy}>
          <Archive className="size-4" />
          Arquivar
        </Button>
      </div>
    </div>
  );
}

function PlanDialog({
  areaId,
  open,
  editing,
  onClose,
  onSaved,
}: {
  areaId: string;
  open: boolean;
  editing: MemberPlan | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [priceCents, setPriceCents] = useState(editing?.priceCents ?? 0);
  const [benefits, setBenefits] = useState(editing?.benefits ?? "");
  const [annualEnabled, setAnnualEnabled] = useState(editing?.annualPriceCents != null);
  const [annualPriceCents, setAnnualPriceCents] = useState(editing?.annualPriceCents ?? 0);
  const savings =
    annualEnabled && priceCents > 0 && annualPriceCents > 0
      ? annualSavingsPercent(annualPriceCents, priceCents)
      : 0;
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;

    // O banco recusa mensal e anual fora de 10 a 12 mensalidades: valida juntos.
    const validation =
      validateMemberPlanName(name) ??
      validateMemberPlanPrice(priceCents) ??
      (annualEnabled ? validateMemberPlanAnnualPrice(annualPriceCents, priceCents) : null);
    if (validation) {
      setError(validation);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      if (editing) {
        await memberAreaRepository.updatePlan(editing.id, {
          name,
          priceCents,
          annualPriceCents: annualEnabled ? annualPriceCents : null,
          benefits,
        });
        toast.success("Plano atualizado.");
      } else {
        await memberAreaRepository.createPlan(areaId, {
          name,
          priceCents,
          annualPriceCents: annualEnabled ? annualPriceCents : null,
          benefits,
        });
        toast.success("Plano criado.");
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar o plano.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{editing ? "Editar plano" : "Novo plano"}</DialogTitle>
            <DialogDescription>
              Quem já assina continua pagando o valor da época em que assinou.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            <Label htmlFor="plan-name">Nome do plano</Label>
            <Input
              id="plan-name"
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, MEMBER_PLAN_LIMITS.name.max))}
              maxLength={MEMBER_PLAN_LIMITS.name.max}
              placeholder="Ex.: Membro"
              required
              disabled={submitting}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="plan-price">Preço por mês</Label>
            <PriceInput
              id="plan-price"
              valueCents={priceCents}
              onChangeCents={setPriceCents}
              maxCents={MEMBER_PLAN_LIMITS.priceMaxCents}
              disabled={submitting}
            />
            <p className="text-muted-foreground text-xs">
              De {formatBRL(MEMBER_PLAN_LIMITS.priceMinCents)} a{" "}
              {formatBRL(MEMBER_PLAN_LIMITS.priceMaxCents)}.
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background p-4">
              <input
                type="checkbox"
                checked={annualEnabled}
                onChange={(e) => {
                  setAnnualEnabled(e.target.checked);
                  if (e.target.checked && annualPriceCents === 0 && priceCents > 0) {
                    setAnnualPriceCents(priceCents * MEMBER_PLAN_ANNUAL_LIMITS.minMonths);
                  }
                }}
                className="size-4 accent-primary"
                disabled={submitting}
              />
              <span className="flex flex-col gap-0.5 text-left">
                <span className="font-semibold">Oferecer plano anual</span>
                <span className="text-muted-foreground text-xs">
                  Pago de uma vez no cartão e renovado todo ano
                </span>
              </span>
            </label>

            {annualEnabled && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="plan-annual-price">Preço por ano</Label>
                <PriceInput
                  id="plan-annual-price"
                  valueCents={annualPriceCents}
                  onChangeCents={setAnnualPriceCents}
                  maxCents={MEMBER_PLAN_LIMITS.priceMaxCents * MEMBER_PLAN_ANNUAL_LIMITS.maxMonths}
                  disabled={submitting}
                />
                <p className="text-muted-foreground text-xs">
                  Entre {MEMBER_PLAN_ANNUAL_LIMITS.minMonths} e {MEMBER_PLAN_ANNUAL_LIMITS.maxMonths}{" "}
                  mensalidades
                  {priceCents > 0 &&
                    ` (${formatBRL(priceCents * MEMBER_PLAN_ANNUAL_LIMITS.minMonths)} a ${formatBRL(priceCents * MEMBER_PLAN_ANNUAL_LIMITS.maxMonths)})`}
                  .{savings > 0 && ` O membro economiza ${savings}% em relação ao mensal.`}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="plan-benefits">O que inclui (opcional)</Label>
            <Textarea
              id="plan-benefits"
              value={benefits}
              onChange={(e) =>
                setBenefits(e.target.value.slice(0, MEMBER_PLAN_LIMITS.benefitsMax))
              }
              className="min-h-28"
              maxLength={MEMBER_PLAN_LIMITS.benefitsMax}
              placeholder={"Acesso à comunidade\nEncontro ao vivo toda semana\nTodas as gravações"}
              disabled={submitting}
            />
          </div>

          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Salvando..." : editing ? "Salvar plano" : "Criar plano"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
