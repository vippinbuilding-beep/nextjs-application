-- Vagas de edição de vídeo (docs/vagas-edicao).
--
-- Uma coleta para a plataforma toda: `job_posts` não tem criador. Só o
-- servidor escreve (cron e webhook, com a service role). O browser lê só as
-- vagas visíveis e abertas, e só quem é membro ativo (ou dono) de uma área com
-- a página de vagas ligada (`private.has_jobs_board_access`). Mesmo assim, o
-- texto original, os dados da fonte e a resposta da IA nunca saem para o
-- browser: `authenticated` só tem SELECT nas colunas que a página usa.

create table if not exists public.job_posts (
  id              text        primary key,
  source          text        not null,
  url             text        not null,
  posted_at       timestamptz not null,
  first_seen      timestamptz not null default now(),
  last_seen       timestamptz not null default now(),
  -- Fontes por janela: posted_at + 21 dias. Listagem completa: null (fecha
  -- quando some numa coleta bem-sucedida).
  closes_at       timestamptz,
  is_open         boolean     not null default true,

  -- Como a fonte trouxe (só o servidor lê).
  raw_title       text        not null,
  raw_text        text        not null,
  source_data     jsonb       not null default '{}'::jsonb,

  -- Triagem da IA (só o servidor lê).
  triage          jsonb,
  triage_version  integer,
  triage_attempts integer     not null default 0,
  triaged_at      timestamptz,
  -- Reserva do lote: duas triagens ao mesmo tempo não pagam a IA duas vezes.
  triage_claimed_at timestamptz,

  -- Derivadas pelas regras (@vippin/core/domain/job-board).
  visible         boolean     not null default false,
  title           text,
  summary         text,
  pay_min_cents   bigint,
  pay_max_cents   bigint,
  pay_currency    text,
  pay_unit        text,
  format          text,
  niche           text        not null default '',
  keywords        text[]      not null default '{}',
  work_mode       text,
  city            text        not null default '',
  job_type        text        not null default '',
  location        text        not null default '',
  beginner_ok     boolean     not null default false,
  paid_trial      boolean     not null default false,
  subscribers     bigint,
  avatar_url      text,
  employer_name   text        not null default '',
  lang            text,
  origin          text,
  is_good_pay     boolean     not null default false,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ── CHECKs ─────────────────────────────────────────────────────────────────

alter table public.job_posts drop constraint if exists job_posts_id_format;
alter table public.job_posts add constraint job_posts_id_format
  check (char_length(id) between 3 and 200 and id like source || '-%');

alter table public.job_posts drop constraint if exists job_posts_source_valid;
alter table public.job_posts add constraint job_posts_source_valid
  check (source in ('ytjobs', 'himalayas', 'linkedin', 'indeed', 'x', 'reddit'));

alter table public.job_posts drop constraint if exists job_posts_url_https;
alter table public.job_posts add constraint job_posts_url_https
  check (url like 'https://%' and char_length(url) <= 2000);

alter table public.job_posts drop constraint if exists job_posts_raw_len;
alter table public.job_posts add constraint job_posts_raw_len
  check (char_length(raw_title) <= 500 and char_length(raw_text) <= 20000);

alter table public.job_posts drop constraint if exists job_posts_triage_attempts_range;
alter table public.job_posts add constraint job_posts_triage_attempts_range
  check (triage_attempts between 0 and 10);

alter table public.job_posts drop constraint if exists job_posts_text_len;
alter table public.job_posts add constraint job_posts_text_len
  check (
    (title is null or char_length(title) <= 60)
    and (summary is null or char_length(summary) <= 220)
    and char_length(niche) <= 40
    and char_length(city) <= 120
    and char_length(job_type) <= 60
    and char_length(location) <= 120
    and char_length(employer_name) <= 200
    and cardinality(keywords) <= 12
  );

alter table public.job_posts drop constraint if exists job_posts_lists_valid;
alter table public.job_posts add constraint job_posts_lists_valid
  check (
    (format is null or format in (
      'Vídeo longo', 'Shorts', 'Podcast', 'Anúncios e UGC', 'Documentário',
      'Animação', 'Cortes e compilações', 'Outro'
    ))
    and (pay_unit is null or pay_unit in ('vídeo', 'hora', 'semana', 'mês', 'ano', 'projeto'))
    and (work_mode is null or work_mode in ('remota', 'presencial', 'híbrida'))
    and (lang is null or lang in ('en', 'pt', 'es', 'fr', 'de'))
    and (origin is null or origin in ('gringa', 'brasileira'))
  );

-- Pagamento como publicado: valor e moeda juntos, faixa em ordem.
alter table public.job_posts drop constraint if exists job_posts_pay_valid;
alter table public.job_posts add constraint job_posts_pay_valid
  check (
    (pay_min_cents is null and pay_max_cents is null and pay_currency is null and pay_unit is null)
    or (
      pay_min_cents >= 0
      and pay_max_cents >= pay_min_cents
      and pay_currency ~ '^[A-Z]{3}$'
    )
  );

alter table public.job_posts drop constraint if exists job_posts_media_valid;
alter table public.job_posts add constraint job_posts_media_valid
  check (
    (avatar_url is null or (avatar_url like 'https://%' and char_length(avatar_url) <= 2000))
    and (subscribers is null or subscribers >= 0)
  );

-- Só fica visível o que tem tudo que a página mostra.
alter table public.job_posts drop constraint if exists job_posts_visible_complete;
alter table public.job_posts add constraint job_posts_visible_complete
  check (
    not visible
    or (
      title is not null and summary is not null and format is not null
      and work_mode is not null and lang is not null and origin is not null
      and triage is not null
    )
  );

-- ── Índices ────────────────────────────────────────────────────────────────

-- Página: as visíveis e abertas, das mais recentes.
create index if not exists job_posts_board_idx
  on public.job_posts (posted_at desc)
  where visible and is_open;

-- Coleta: fechar as vagas de uma fonte que sumiram.
create index if not exists job_posts_source_open_idx
  on public.job_posts (source, is_open, last_seen);

-- Triagem: abertas que ainda não passaram pela versão atual do prompt.
create index if not exists job_posts_triage_queue_idx
  on public.job_posts (triage_version, first_seen)
  where is_open;

-- ── updated_at ─────────────────────────────────────────────────────────────

create or replace function public.set_job_posts_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists job_posts_set_updated_at on public.job_posts;
create trigger job_posts_set_updated_at
  before update on public.job_posts
  for each row
  execute function public.set_job_posts_updated_at();

-- ── RLS e privilégios ──────────────────────────────────────────────────────

alter table public.job_posts enable row level security;

drop policy if exists "Job posts are readable by job board members" on public.job_posts;
create policy "Job posts are readable by job board members"
  on public.job_posts for select
  to authenticated
  using (
    visible
    and is_open
    and (select private.has_jobs_board_access())
  );

revoke all on public.job_posts from anon, authenticated;
grant select (
  id, source, url, posted_at, first_seen, title, summary,
  pay_min_cents, pay_max_cents, pay_currency, pay_unit,
  format, niche, keywords, work_mode, city, job_type, location,
  beginner_ok, paid_trial, subscribers, avatar_url, employer_name,
  lang, origin, is_good_pay
) on public.job_posts to authenticated;
grant all on public.job_posts to service_role;

-- ── Status da página (uma linha só) ────────────────────────────────────────

create table if not exists public.job_board_status (
  id         smallint    primary key default 1,
  updated_at timestamptz,
  checked    integer     not null default 0,
  counts     jsonb       not null default '{}'::jsonb,
  -- Visíveis no início da coleta diária anterior (alerta de queda).
  daily_visible integer
);

alter table public.job_board_status drop constraint if exists job_board_status_singleton;
alter table public.job_board_status add constraint job_board_status_singleton
  check (id = 1 and checked >= 0 and jsonb_typeof(counts) = 'object');

insert into public.job_board_status (id) values (1) on conflict (id) do nothing;

alter table public.job_board_status enable row level security;

drop policy if exists "Job board status is readable by job board members" on public.job_board_status;
create policy "Job board status is readable by job board members"
  on public.job_board_status for select
  to authenticated
  using ((select private.has_jobs_board_access()));

revoke all on public.job_board_status from anon, authenticated;
grant select on public.job_board_status to authenticated;
grant all on public.job_board_status to service_role;

-- ── Log das coletas (só o servidor) ────────────────────────────────────────

create table if not exists public.job_source_runs (
  id           uuid        primary key default gen_random_uuid(),
  source       text        not null,
  -- Busca da execução (ex.: "video editor (us, remote)").
  label        text        not null default '',
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  status       text        not null default 'running',
  apify_run_id text,
  fetched      integer     not null default 0,
  new_jobs     integer     not null default 0,
  error        text,
  cost_usd     numeric(10, 4)
);

alter table public.job_source_runs drop constraint if exists job_source_runs_valid;
alter table public.job_source_runs add constraint job_source_runs_valid
  check (
    source in ('ytjobs', 'himalayas', 'linkedin', 'indeed', 'x', 'reddit', 'triage')
    and status in ('running', 'ok', 'failed', 'timed_out')
    and fetched >= 0
    and new_jobs >= 0
    and (cost_usd is null or cost_usd >= 0)
    and char_length(label) <= 200
    and (error is null or char_length(error) <= 2000)
    and (finished_at is null or finished_at >= started_at)
  );

create unique index if not exists job_source_runs_apify_run_idx
  on public.job_source_runs (apify_run_id)
  where apify_run_id is not null;

create index if not exists job_source_runs_source_idx
  on public.job_source_runs (source, started_at desc);

alter table public.job_source_runs enable row level security;
-- Sem policy: o browser não lê nem escreve. O dashboard usa a service role.
revoke all on public.job_source_runs from anon, authenticated;
grant all on public.job_source_runs to service_role;

notify pgrst, 'reload schema';
