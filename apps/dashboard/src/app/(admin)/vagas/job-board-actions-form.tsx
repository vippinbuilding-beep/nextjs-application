"use client";

import { useActionState } from "react";

import { JOB_SOURCE_IDS, JOB_SOURCES } from "@vippin/core/domain/job-board";
import { Button } from "@vippin/ui/button";

import { runJobBoardAction, type JobBoardActionState } from "./actions";

export function JobBoardActionsForm() {
  const [state, formAction, pending] = useActionState<JobBoardActionState, FormData>(runJobBoardAction, {});

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="action" value="collect" disabled={pending}>
          Rodar coleta agora
        </Button>
        <Button type="submit" name="action" value="triage" variant="outline" disabled={pending}>
          Triar pendentes
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          name="source"
          aria-label="Fonte para retriar"
          className="border-input bg-card h-10 rounded-xl border px-3 text-sm"
          defaultValue=""
        >
          <option value="">Todas as fontes</option>
          {JOB_SOURCE_IDS.map((source) => (
            <option key={source} value={source}>
              {JOB_SOURCES[source].label}
            </option>
          ))}
        </select>
        <Button type="submit" name="action" value="retriage" variant="outline" disabled={pending}>
          Retriar com o prompt atual
        </Button>
      </div>
      {state.error && (
        <p className="text-destructive text-sm" role="alert">
          {state.error}
        </p>
      )}
      {state.message && <p className="text-muted-foreground text-sm">{state.message} Atualize a página em alguns minutos.</p>}
    </form>
  );
}
