# 01. Banco, regras e repositório

**Objetivo:** guardar as vagas no Postgres com leitura liberada só para quem
pode ver a página, e ter as regras do SME Vagas (`#regras` e `#pagabem`) como
funções puras e testadas. Nada é coletado ainda; dá para testar com linhas
inseridas à mão.

Branch: `feat/vagas-banco-e-regras`.

## Banco

### `20270110_member_area_pages.sql`

Páginas extras que o admin liga numa área. Por enquanto só `jobs`. É uma tabela
à parte, e não uma coluna em `member_areas`, porque o dono pode editar a própria
área pela RLS, e esta chave só pode ser mudada pelo admin (D2).

```sql
create table public.member_area_pages (
  area_id    uuid        not null references public.member_areas (id) on delete cascade,
  page       text        not null check (page in ('jobs')),
  enabled_by uuid        references auth.users (id) on delete set null,
  enabled_at timestamptz not null default now(),
  primary key (area_id, page)
);
```

- RLS: `select` para quem lê a área (área `active`, ou dono). **Nenhuma
  policy de escrita**: só a service role, pelo `apps/dashboard` (PR 4).
- `private.has_jobs_board_access()`: `security definer`, no padrão de
  `private.has_membership_access`. Verdadeiro se existir uma área com a
  página `jobs` em que `private.has_membership_access(area_id)` seja
  verdadeiro (o dono entra por ela).

### `20270111_job_posts.sql`

**`job_posts`** (global, uma linha por vaga, chave = id da fonte):

| Grupo | Colunas |
|-------|---------|
| Identidade | `id text pk` (`ytjobs-46947`, `reddit-t3_abc123`), `source` (CHECK na lista de fontes), `url` (CHECK `https://`) |
| Datas | `posted_at`, `first_seen`, `last_seen`, `closes_at`, `is_open` |
| Da fonte | `raw_title`, `raw_text` (CHECK ≤ 20.000), `source_data jsonb` (pagamento publicado, local, empregador, inscritos, foto, dicas) |
| Triagem | `triage jsonb`, `triage_version int`, `triage_attempts int`, `triaged_at` |
| Derivadas pelas regras | `visible`, `title`, `summary`, `pay_min_cents`, `pay_max_cents`, `pay_currency`, `pay_unit`, `format`, `niche`, `keywords text[]`, `work_mode`, `city`, `job_type`, `location`, `beginner_ok`, `paid_trial`, `subscribers`, `avatar_url`, `employer_name`, `lang`, `origin`, `is_good_pay` |

- O pagamento fica em centavos, como todo dinheiro do projeto, mas **sem
  conversão de moeda**: é o valor publicado, na moeda e no período publicados.
- CHECKs nas listas fechadas (`format`, `pay_unit`, `work_mode`, `origin`,
  `lang`, `pay_currency`) e nos tamanhos (`title` ≤ 60, `summary` ≤ 220).
- RLS: `select` com `visible and is_open and private.has_jobs_board_access()`.
  Sem escrita para o browser.
- Privilégio por coluna: `authenticated` lê só as colunas que a página usa,
  nunca `raw_text`, `source_data` ou `triage`.
- Índices: `(visible, is_open, posted_at desc)`, `(source, is_open)` e um
  parcial para a fila da triagem (`where triage_version is distinct from ...`
  fica no código; o índice cobre `triaged_at is null`).

**`job_board_status`** (uma linha só, `id = 1`): `updated_at`, `checked`,
`counts jsonb`. Alimenta a linha de status da página. Leitura com a mesma
regra de acesso.

**`job_source_runs`** (log): `id`, `source`, `started_at`, `finished_at`,
`status` (`running`, `ok`, `failed`, `timed_out`), `apify_run_id`, `fetched`,
`new_jobs`, `error`, `cost_usd`. Sem leitura pelo browser; o dashboard lê com
a service role (PR 5).

### Abertura (D8)

O SME considera aberta a vaga que apareceu na última coleta, mas LinkedIn e
Indeed só buscam os últimos 1 a 3 dias. Por isso a regra muda conforme a fonte:

| Tipo | Fontes | Fecha quando |
|------|--------|--------------|
| Listagem completa | `ytjobs`, `himalayas` | não aparece numa coleta **bem-sucedida** da fonte |
| Janela | `linkedin`, `indeed`, `x`, `reddit` | `closes_at = posted_at + N dias` (`POST_OPEN_DAYS = 21`; o Indeed também fecha a vaga marcada como expirada) |

Fonte que falhou não fecha nada: as vagas dela continuam no ar, como no SME.

### Na apresentação

Fica para o PR 4: a RPC `get_member_area_preview` ainda não está na `develop`
(veio no branch da apresentação). Enquanto isso, a página pública conta no
servidor, com a service role, quantas vagas visíveis estão abertas e se a
página está ligada. É só a contagem, nunca o conteúdo.

## Core

- `@vippin/core/models/job-post`: `JobPost` (campos derivados, camelCase),
  `JobSource`, `JobFormat`, `JobPayUnit`, `JobWorkMode`, `JobOrigin`,
  `JobBoardStatus`.
- `@vippin/core/domain/job-board`, só funções puras:
  - Constantes: `JOB_SOURCES` (com o rótulo e o tipo listagem ou janela),
    `JOB_FORMATS`, `JOB_PAY_UNITS`, `POST_OPEN_DAYS = 21`,
    `MIN_TEXT_FOR_TRIAGE = 40`, `MIN_POST_CHARS = 60`, `TRIAGE_BATCH_SIZE = 12`,
    `TRIAGE_PARALLEL = 3`, `JOB_BOARD_PAGE_SIZE = 36`.
  - `GOOD_PAY_FLOOR_USD` (hora 20, semana 375, mês 1.500, ano 18.000,
    vídeo 100, projeto 300) e `isGoodPay(job)`: só dólar, compara o
    **máximo**, período desconhecido nunca passa.
  - `openToBrazil(job, triage)`: descarta `location` que começa com "Só " e
    `open_to_brazil === false`.
  - `resolvePay(source, triage)`: o pagamento da fonte ganha; o da IA só
    entra quando a fonte não tem nenhum, e sempre em dólar.
  - `formatPayLabel(pay)`: "US$ 600–1.200 por projeto", "R$ 3.000–3.100 por mês",
    "Valor a combinar".
  - `detectLang(text)` (en, pt, es, fr, de por palavras comuns) e
    `jobOrigin(job)` (brasileira se o texto está em português e não é "Só
    Portugal", ou se paga em BRL; senão gringa).
  - `safeHttpsUrl(url)` e a foto: só https; vaga do X fica sem foto.
  - `buildBoardFields(job, triage)`: devolve as colunas derivadas e `visible`
    (`keep` verdadeiro e aberta ao Brasil).
  - `isJobOpen(job, now)`: aplica a tabela de abertura.
  - Para a página: `normalizeSearch` (sem acento, minúsculas),
    `filterJobs(jobs, filters, now)`, `sortJobs`, `countByFacet`.

## Supabase

- `JobBoardRepository` em `@vippin/core/repositories/job-board-repository`:
  `listOpenJobs()` e `getStatus()`.
- `SupabaseJobBoardRepository` (só leitura, com RLS), registrado como
  `jobBoardRepository`.
- A escrita (merge, triagem, regras) fica em `apps/web/src/lib/job-board/`,
  com o client admin (`server-only`), porque só roda em cron e webhook.

## Testes

- `apps/web/tests/unit/job-board-rules.test.ts`, com os casos do SME:
  - 100 por vídeo passa, 99 não passa, 1.499 por mês não passa;
  - "US$ 600–1.200 por projeto" usa 1.200; BRL nunca ganha o selo;
  - "Só Estados Unidos" sai; presencial em São Paulo fica;
  - `detectLang` e `jobOrigin` com textos reais curtos;
  - `isJobOpen` nos dois tipos, e fonte com falha não fecha nada.
- `apps/web/tests/unit/job-board-filter.test.ts`: busca sem acento, os
  selos se somam, ordenação por maior valor.
- `apps/web/supabase/tests/job_board_rls.sql` (termina em `rollback`):
  - anon não lê;
  - membro de área sem a página não lê;
  - membro ativo de área com a página lê;
  - membro cancelado não lê;
  - o dono lê;
  - o dono não consegue inserir em `member_area_pages`;
  - ninguém lê `raw_text`.

## Checklist

- [ ] Migrations e `supabase db push` no projeto de teste
- [ ] `job_board_rls.sql` passando
- [ ] Models, domínio, repositório e factory
- [ ] Testes unitários
- [ ] `pnpm lint`, `pnpm typecheck`
