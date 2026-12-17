# Vagas de edição de vídeo na área de membros

Plano para uma página de vagas de edição de vídeo que o admin liga na área de
membros de um criador. A coleta, a triagem por IA e as regras se baseiam no
SME Vagas (coletor diário de 7 fontes, triagem por IA e filtro no navegador),
refeitos com o que a Vippin já tem: Postgres com RLS no lugar do `store.json`,
Vercel Cron no lugar do timer do systemd, testes em `apps/web/tests` e o
repository pattern.

Cada arquivo desta pasta é **um PR**, na ordem em que devem sair.

| # | Arquivo | Entrega | Depende de |
|---|---------|---------|------------|
| 0 | [00-decisoes.md](00-decisoes.md) | Decisões fechadas e em aberto | — |
| 1 | [01-banco-e-regras.md](01-banco-e-regras.md) | Tabelas, RLS, modelos, repositório, regras puras e testes | — |
| 2 | [02-coleta.md](02-coleta.md) | Fontes grátis (YT Jobs, Himalayas) e Apify (LinkedIn, Indeed, X, Reddit), cron e webhook | 1 |
| 3 | [03-triagem-ia.md](03-triagem-ia.md) | Triagem pela OpenRouter (Claude Haiku 5.5), regras aplicadas e vagas visíveis | 2 |
| 4 | [04-pagina-vagas.md](04-pagina-vagas.md) | `/@slug/membros/vagas`, chave no dashboard, argumento na apresentação | 1, 3 |
| 5 | [05-acompanhamento.md](05-acompanhamento.md) | Execuções, custos e reprocessar no dashboard | 2, 3 |

O Discord ficou para depois. O estudo de como fazer está em
[futuro-discord.md](futuro-discord.md).

## Como funciona

```
07:00 (cron diário)
  ├─ YT Jobs e Himalayas: fetch direto ───────────────┐
  └─ Apify: dispara os atores com webhook             │
        └─ quando cada um termina: /api/webhooks/apify ┤
                                                      ▼
                                   job_posts (merge por id: first_seen, last_seen, aberta)
                                                      ▼
                       triagem pela OpenRouter (só as novas, lotes de 12, 3 em paralelo)
                                                      ▼
                       regras em código (@vippin/core/domain/job-board) → visible
                                                      ▼
            /@slug/membros/vagas (RLS: só membros de área com a página ligada)
```

- **Uma coleta para a plataforma toda.** As vagas são as mesmas em todas as
  áreas; o custo não cresce com o número de criadores.
- **Só edição de vídeo.** O criador não configura nada: fontes, termos e
  filtros são fixos no código.
- **Ligada pelo admin.** O criador não liga a página sozinho enquanto o
  recurso está em teste (D2).

## Do SME Vagas para a Vippin

| SME Vagas | Vippin |
|-----------|--------|
| `data/store.json` | `job_posts` no Postgres |
| `site/jobs.json` público | leitura com RLS por membership |
| timer do systemd às 07:00 | Vercel Cron (`vercel.json`, UTC) |
| espera o Apify fazendo polling por até 15 min | webhook do Apify ao fim de cada execução |
| `claude -p` / SDK da Anthropic | OpenRouter por `fetch` (D1) |
| `GOOD` duplicado no site e em `rules.mjs` | uma tabela em `@vippin/core/domain/job-board` |
| `index.html` com JS puro | página React no `CommunityShell`, Espectro 2 |
| `node --test` com fixtures | `apps/web/tests/unit` com fixtures |

## Fora do escopo do MVP

- Curadoria do criador (esconder, fixar ou criar vaga própria) (D4).
- Vagas salvas, alertas e notificações de vaga nova.
- Restringir a página a um plano específico (D3).
- Outros nichos além de edição de vídeo.

## Mapa de migrations

Confira a `develop` antes de abrir o PR 1: as gravações da issue 25 (PRs 4
e 5) também vão pegar as próximas datas livres. Nunca dois arquivos com o mesmo
`YYYYMMDD`.

| Arquivo (proposto) | PR |
|--------------------|----|
| `20270110_member_area_pages.sql` (+ `private.has_jobs_board_access`) | 1 |
| `20270111_job_posts.sql` (+ `job_board_status`, `job_source_runs`) | 1 |

## Variáveis de ambiente novas (só servidor)

| Variável | Uso |
|----------|-----|
| `APIFY_TOKEN` | disparar atores e ler datasets |
| `APIFY_WEBHOOK_SECRET` | conferir o webhook do Apify |
| `OPENROUTER_API_KEY` | triagem |
| `JOBS_TRIAGE_MODEL` | modelo da OpenRouter (D6) |
| `JOBS_SOURCES` | fontes ligadas, ex.: `ytjobs,himalayas,linkedin,indeed,x,reddit` (D5) |

O `CRON_SECRET` já existe. Documente as novas no `.env.local.example`.

## Antes de cada PR

```bash
pnpm lint
pnpm typecheck
pnpm --filter @vippin/web test
pnpm build   # conferir o tamanho de /@slug/membros/vagas
```
