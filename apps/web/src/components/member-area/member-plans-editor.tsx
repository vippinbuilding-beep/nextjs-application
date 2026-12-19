"use client";

import { Archive, ArchiveRestore, Pencil, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { SaveButton, type SaveButtonStatus } from "@/components/ui/save-button";
import { SegmentedPills } from "@/components/ui/segmented-pills";
import { TitleField } from "@/components/ui/title-field";
import { focusInvalidField } from "@/lib/forms/event-shortcuts";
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
  DialogHeader,
  DialogTitle,
} from "@vippin/ui/dialog";
import { Label } from "@vippin/ui/label";
import { cn } from "@vippin/ui/lib/utils";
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

const PLAN_SAVED_MS = 420;

const ANNUAL_PRESET_OPTIONS = [
  { value: "10", label: "2 meses grátis" },
  { value: "11", label: "1 mês grátis" },
  { value: "12", label: "Sem desconto" },
] as const;

type PlanErrorField = "name" | "price" | "annualPrice";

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
  const [fieldError, setFieldError] = useState<{
    field: PlanErrorField;
    message: string;
  } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveButtonStatus>("idle");

  const nameRef = useRef<HTMLTextAreaElement>(null);
  const priceWrapRef = useRef<HTMLDivElement>(null);
  const annualPriceWrapRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const busy = saveStatus !== "idle";
  const savings =
    annualEnabled && priceCents > 0 && annualPriceCents > 0
      ? annualSavingsPercent(annualPriceCents, priceCents)
      : 0;

  const activeAnnualPreset =
    priceCents > 0
      ? ANNUAL_PRESET_OPTIONS.find(
          (option) => annualPriceCents === priceCents * Number(option.value),
        )?.value ?? null
      : null;

  function clearFieldError(field: PlanErrorField) {
    setFieldError((current) => (current?.field === field ? null : current));
  }

  function showValidationError(field: PlanErrorField, message: string) {
    setFieldError({ field, message });
    setSubmitError(null);
    const target =
      field === "name"
        ? nameRef.current
        : field === "price"
          ? priceWrapRef.current?.querySelector<HTMLElement>("input") ?? priceWrapRef.current
          : annualPriceWrapRef.current?.querySelector<HTMLElement>("input") ??
            annualPriceWrapRef.current;
    focusInvalidField(target);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;

    const nameProblem = validateMemberPlanName(name);
    if (nameProblem) {
      showValidationError("name", nameProblem);
      return;
    }

    const priceProblem = validateMemberPlanPrice(priceCents);
    if (priceProblem) {
      showValidationError("price", priceProblem);
      return;
    }

    // The database rejects annual prices outside 10 to 12 monthly payments.
    if (annualEnabled) {
      const annualProblem = validateMemberPlanAnnualPrice(annualPriceCents, priceCents);
      if (annualProblem) {
        showValidationError("annualPrice", annualProblem);
        return;
      }
    }

    setFieldError(null);
    setSubmitError(null);
    setSaveStatus("saving");
    try {
      if (editing) {
        await memberAreaRepository.updatePlan(editing.id, {
          name,
          priceCents,
          annualPriceCents: annualEnabled ? annualPriceCents : null,
          benefits,
        });
      } else {
        await memberAreaRepository.createPlan(areaId, {
          name,
          priceCents,
          annualPriceCents: annualEnabled ? annualPriceCents : null,
          benefits,
        });
      }

      setSaveStatus("saved");
      await new Promise((resolve) => setTimeout(resolve, PLAN_SAVED_MS));
      if (!mountedRef.current) return;

      toast.success(editing ? "Plano atualizado." : "Plano criado.");
      await onSaved();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Não foi possível salvar o plano.");
      setSaveStatus("idle");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && !busy && onClose()}>
      <DialogContent className="flex max-h-[90vh] max-w-lg flex-col gap-0 overflow-hidden rounded-2xl p-0">
        <DialogHeader className="border-border/70 shrink-0 border-b px-6 py-5 pr-12">
          <DialogTitle className="text-xl">{editing ? "Editar plano" : "Novo plano"}</DialogTitle>
          <DialogDescription className="text-balance">
            Quem já assina continua pagando o valor da época em que assinou.
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
            <div className="flex flex-col gap-6">
              <TitleField
                id="plan-name"
                label="Nome do plano"
                value={name}
                onChange={(next) => {
                  setName(next);
                  clearFieldError("name");
                }}
                maxLength={MEMBER_PLAN_LIMITS.name.max}
                placeholder="Nome do plano"
                size="dialog"
                autoFocus={!editing}
                disabled={busy}
                error={fieldError?.field === "name" ? fieldError.message : null}
                inputRef={nameRef}
              />

              <div ref={priceWrapRef} className="flex flex-col gap-2">
                <Label htmlFor="plan-price" className="text-sm font-medium">
                  Preço por mês
                </Label>
                <PriceInput
                  id="plan-price"
                  valueCents={priceCents}
                  onChangeCents={(next) => {
                    setPriceCents(next);
                    clearFieldError("price");
                  }}
                  maxCents={MEMBER_PLAN_LIMITS.priceMaxCents}
                  disabled={busy}
                  className="h-11 text-base md:text-[15px]"
                />
                {fieldError?.field === "price" ? (
                  <p role="alert" className="text-destructive text-[13px] font-medium">
                    {fieldError.message}
                  </p>
                ) : (
                  <p className="text-muted-foreground text-[13px] tabular-nums">
                    De {formatBRL(MEMBER_PLAN_LIMITS.priceMinCents)} a{" "}
                    {formatBRL(MEMBER_PLAN_LIMITS.priceMaxCents)}.
                  </p>
                )}
              </div>

              <div className="border-border/70 flex flex-col gap-4 border-t pt-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="plan-annual-toggle" className="text-[15px] font-medium">
                      Oferecer plano anual
                    </Label>
                    <p className="text-muted-foreground text-balance text-[13px]">
                      Pago de uma vez no cartão e renovado todo ano.
                    </p>
                  </div>

                  <button
                    id="plan-annual-toggle"
                    type="button"
                    role="switch"
                    aria-checked={annualEnabled}
                    disabled={busy}
                    onClick={() => {
                      const next = !annualEnabled;
                      setAnnualEnabled(next);
                      if (!next) clearFieldError("annualPrice");
                      if (next && annualPriceCents === 0 && priceCents > 0) {
                        setAnnualPriceCents(priceCents * MEMBER_PLAN_ANNUAL_LIMITS.minMonths);
                      }
                    }}
                    className={cn(
                      "relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 outline-none focus-visible:ring-4 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50",
                      annualEnabled ? "bg-secondary" : "bg-muted-foreground/30",
                    )}
                  >
                    <span
                      className={cn(
                        "ease-spring-soft pointer-events-none block size-5 rounded-full transition-transform duration-200",
                        annualEnabled
                          ? "bg-secondary-foreground translate-x-6"
                          : "bg-background translate-x-1",
                      )}
                    />
                  </button>
                </div>

                {annualEnabled && (
                  <div
                    ref={annualPriceWrapRef}
                    className="animate-[pop_200ms_var(--spring-soft)_both] flex flex-col gap-3"
                  >
                    {priceCents >= MEMBER_PLAN_LIMITS.priceMinCents && (
                      <SegmentedPills
                        options={ANNUAL_PRESET_OPTIONS}
                        value={activeAnnualPreset}
                        onChange={(months) => {
                          setAnnualPriceCents(priceCents * Number(months));
                          clearFieldError("annualPrice");
                        }}
                        ariaLabel="Atalhos de desconto anual"
                        disabled={busy}
                      />
                    )}

                    <div className="flex flex-col gap-2">
                      <Label htmlFor="plan-annual-price" className="text-sm font-medium">
                        Preço por ano
                      </Label>
                      <PriceInput
                        id="plan-annual-price"
                        valueCents={annualPriceCents}
                        onChangeCents={(next) => {
                          setAnnualPriceCents(next);
                          clearFieldError("annualPrice");
                        }}
                        maxCents={
                          MEMBER_PLAN_LIMITS.priceMaxCents * MEMBER_PLAN_ANNUAL_LIMITS.maxMonths
                        }
                        disabled={busy}
                        className="h-11 text-base md:text-[15px]"
                      />
                      {fieldError?.field === "annualPrice" ? (
                        <p role="alert" className="text-destructive text-[13px] font-medium">
                          {fieldError.message}
                        </p>
                      ) : (
                        <p className="text-muted-foreground text-balance text-[13px] tabular-nums">
                          Entre {MEMBER_PLAN_ANNUAL_LIMITS.minMonths} e{" "}
                          {MEMBER_PLAN_ANNUAL_LIMITS.maxMonths} mensalidades
                          {priceCents > 0 &&
                            ` (${formatBRL(priceCents * MEMBER_PLAN_ANNUAL_LIMITS.minMonths)} a ${formatBRL(priceCents * MEMBER_PLAN_ANNUAL_LIMITS.maxMonths)})`}
                          .{savings > 0 && ` O membro economiza ${savings}% em relação ao mensal.`}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="border-border/70 flex flex-col gap-2 border-t pt-6">
                <Label htmlFor="plan-benefits" className="text-sm font-medium">
                  O que inclui (opcional)
                </Label>
                <Textarea
                  id="plan-benefits"
                  value={benefits}
                  onChange={(e) =>
                    setBenefits(e.target.value.slice(0, MEMBER_PLAN_LIMITS.benefitsMax))
                  }
                  className="min-h-28 text-base md:text-[15px]"
                  maxLength={MEMBER_PLAN_LIMITS.benefitsMax}
                  placeholder={
                    "Acesso à comunidade\nEncontro ao vivo toda semana\nTodos os vídeos"
                  }
                  disabled={busy}
                />
                <p className="text-muted-foreground text-right text-[13px] tabular-nums">
                  {benefits.length}/{MEMBER_PLAN_LIMITS.benefitsMax}
                </p>
              </div>

              {submitError && (
                <p className="text-destructive text-sm font-medium" role="alert">
                  {submitError}
                </p>
              )}
            </div>
          </div>

          <div className="bg-card border-border/70 flex shrink-0 items-center justify-end gap-3 border-t px-6 py-4">
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <SaveButton
              status={saveStatus}
              idleLabel={editing ? "Salvar plano" : "Criar plano"}
            />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
