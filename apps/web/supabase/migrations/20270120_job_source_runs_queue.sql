-- Fila das execuções do Apify. No plano grátis só 5 execuções rodam ao mesmo
-- tempo e a coleta dispara ~21: cada busca entra como `queued`, com o ator, o
-- input e os tetos, e sai da fila quando abre vaga (na coleta e a cada webhook).

alter table public.job_source_runs
  add column if not exists actor_id    text,
  add column if not exists run_input   jsonb,
  add column if not exists run_options jsonb;

alter table public.job_source_runs drop constraint if exists job_source_runs_valid;
alter table public.job_source_runs add constraint job_source_runs_valid
  check (
    source in ('ytjobs', 'himalayas', 'linkedin', 'indeed', 'x', 'reddit', 'triage')
    and status in ('queued', 'running', 'ok', 'failed', 'timed_out')
    and fetched >= 0
    and new_jobs >= 0
    and (cost_usd is null or cost_usd >= 0)
    and char_length(label) <= 200
    and (error is null or char_length(error) <= 2000)
    and (finished_at is null or finished_at >= started_at)
    -- Na fila, a execução precisa do que for preciso para disparar.
    and (status <> 'queued' or (actor_id is not null and run_input is not null and run_options is not null))
  );

-- A fila é lida por ordem de chegada.
create index if not exists job_source_runs_queued_idx
  on public.job_source_runs (started_at)
  where status = 'queued';

notify pgrst, 'reload schema';
