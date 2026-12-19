# 02. Coleta: fontes grátis e Apify

**Objetivo:** todo dia, buscar as vagas das fontes e fazer o merge em
`job_posts`. A triagem entra no PR 3; até lá, as vagas ficam com
`visible = false`.

Branch: `feat/vagas-coleta`.

## Formato comum

Cada fonte é um arquivo em `apps/web/src/lib/job-board/sources/` que exporta
`toJob(raw): RawJob | null`, uma função pura e testada com uma resposta real
salva. `RawJob` é o contrato entre as fontes e o resto, como no SME:

```ts
interface RawJob {
  id: string;            // "<fonte>-<id na fonte>"
  source: JobSource;
  url: string;           // https
  postedAt: string;      // ISO
  rawTitle: string;
  rawText: string;
  pay?: { min: number; max: number; currency: string; unit?: JobPayUnit };
  location?: string;     // "Aceita Brasil", "Só Estados Unidos", "Qualquer país"...
  employer?: { name?: string; avatar?: string; subscribers?: number };
  hints?: string[];      // cidade, modalidade, habilidades, avisos da fonte
  expired?: boolean;     // Indeed
}
```

## Fontes

As fontes, os termos e os filtros são os do SME (seção "Palavras-chave"),
como constantes em `lib/job-board/sources/*`:

| Fonte | Como | Termos e filtros |
|-------|------|------------------|
| YT Jobs | `fetch` na API pública, todas as páginas da categoria de edição (`functionalArea=1`), detalhe só das vagas novas, pausa de 0,6 s | sem termo |
| Himalayas | `fetch` na API de busca, até 5 páginas por termo | "video editor", "youtube editor", "short form editor"; título ou categoria precisa ter video, edit, motion, clip, reel, short, youtube ou post-produc |
| LinkedIn | Apify `valig/linkedin-jobs-scraper` | 5 termos para o Brasil e 3 para a América Latina; o título precisa ter uma das palavras de edição |
| Indeed | Apify `valig/indeed-jobs-scraper` | 4 termos com `country: br`; "video editor" remoto em US, UK, CA e AU; descarta as expiradas |
| X | Apify (o ator "cheapest" do SME) | 8 buscas em en e 5 em pt (frases em OR), **uma execução por busca**, paginada (ver abaixo); sem retweet nem resposta, mínimo de 60 caracteres, filtro de autopromoção |
| Reddit | Apify `trudax/reddit-scraper-lite` | r/forhire com [Hiring] e palavra de edição, r/HireAVideoEditor, r/VideoEditingRequests. Configuração contra timeout logo abaixo |

Primeira coleta com janela maior (7 dias; Indeed 14). As seguintes cobrem
só o tempo desde a última execução `ok` da fonte, com 2 h de folga: com duas
coletas por dia, LinkedIn 24 h e Indeed 1 dia, para o teto de 100 por busca
não se gastar com vaga que já temos. Se a última coleta boa for mais antiga,
a janela cresce (LinkedIn 1 semana; Indeed 3 ou 14 dias; X até 7 dias). A
janela sai de `job_source_runs`: sem execução `ok` anterior, é a primeira.

## X paginado

No plano grátis o ator do X devolve no máximo 50 posts por execução; com
todas as frases numa execução só, quase tudo ficava de fora. Agora cada busca
é uma execução com `since_time:<início> until_time:<fim>` e `maxItems` 50.
Quando a página volta cheia, o webhook põe na fila a página seguinte da mesma
busca, com `until_time` no post mais antigo que veio, até chegar ao início da
janela, a uma página incompleta ou a `X_MAX_PAGES` (4). A página viaja em
`run_options.page` (não vai para o Apify). Timeout não pagina.

## Duas coletas por dia

O cron roda às 08:00 e às 18:00 de Brasília (dois crons diários no
`vercel.json`; a da tarde com `?turno=tarde`, compatível com o plano Hobby).
Só a da manhã confere os alertas do dia. O Reddit, a fonte mais cara, roda uma
vez por dia (`oncePerDay` no registro): a coleta da tarde pula se a da manhã
deu certo.

## Reddit sem timeout

No SME, o Reddit era a fonte mais cara (~US$9/mês, cerca de US$0,30/dia) e a
que menos rendia, e as últimas execuções terminaram em timeout. O ator cobra
"a partir de US$1,00 / 1.000 resultados" **mais o uso da plataforma**. Para
~120 posts por dia, o resultado custaria centavos, então o gasto vinha do
tempo de execução (máquina e proxy residencial) até estourar o limite. Corrigir
o timeout também corta o custo.

Pelo que o ator documenta, a lentidão vem quase toda dos padrões dele:

- **Comentários vêm por padrão** (`skipComments: false`, `maxComments: 10`).
  Cada post vira mais uma página aberta pelo proxy residencial, e para vaga
  não precisamos de comentário nenhum.
- **Busca sem `sessionToken`** passa por uma busca web, que só traz posts por
  relevância dos últimos 7 dias. É mais lenta e menos certeira que abrir a
  listagem `/new` do subreddit.
- Rolagem de até 40 s por página (`scrollTimeout`) e até 6 tentativas por
  página (`maxRequestRetries`). Com o proxy lento, isso se acumula.

### Configuração

Entrada do ator, por URL direta em vez de busca (com `startUrls`, os campos
de busca são ignorados):

```json
{
  "startUrls": [
    { "url": "https://www.reddit.com/r/forhire/search/?q=%5BHiring%5D%20video%20editor&restrict_sr=1&sort=new" },
    { "url": "https://www.reddit.com/r/HireAVideoEditor/new/" },
    { "url": "https://www.reddit.com/r/VideoEditingRequests/new/" }
  ],
  "skipComments": true,
  "maxComments": 0,
  "skipCommunity": true,
  "skipUserPosts": true,
  "includeMediaLinks": false,
  "postDateLimit": "<última execução ok − 2 h>",
  "maxPostCount": 50,
  "maxItems": 120,
  "scrollTimeout": 15,
  "navigationTimeout": 30,
  "maxRequestRetries": 2
}
```

- **Só posts novos:** `postDateLimit` vem da última execução `ok` do Reddit
  (com 2 h de folga; a primeira vez, 7 dias). Isso também força a ordem
  "New", então o ator para de rolar quando chega a posts antigos.
- **r/forhire** recebe muito post (os [For Hire] são a maioria) e o ator
  cobra por resultado (US$ 0,0018 no plano grátis), então usamos a busca
  dentro do subreddit (`[Hiring] video editor`, ordem "new") em vez do `/new`.
  O `toJob` ainda filtra [Hiring] e as palavras de edição, como no SME.
- **Teto de cobrança:** `maxItems` 120 e `maxTotalChargeUsd` 0,30 por
  execução (mais o tempo de máquina, que o Apify cobra à parte).
- **Teto na execução, não só na entrada:** dispara com o `timeout` da
  execução em 300 s, memória baixa e o teto de cobrança por execução (os
  parâmetros `timeout`, `memory`, `maxItems` e `maxTotalChargeUsd` do "Run
  Actor"; conferir os nomes na referência da API ao implementar). No pior
  caso a execução para cedo e custa pouco.
- **Timeout não perde nada:** o webhook de `TIMED_OUT` baixa o dataset
  parcial, guarda o que veio e não fecha vagas (ver Fluxo). Como o Reddit é
  uma fonte por janela, o que faltar entra no dia seguinte, porque o
  `postDateLimit` só avança com execução `ok`.

### Validar antes de ligar em produção

1. Rodar no console do Apify com a entrada acima durante 3 dias, anotando
   duração, itens e custo de cada execução. A meta é menos de 5 min e menos de
   US$0,05 por dia.
2. Se ainda estourar, testar sem proxy residencial (o ator escolhe o proxy
   sozinho; ver se aceita forçar datacenter) e com `maxPostCount` menor.
3. Se não resolver, **trocar de ator**. Só o `sources/reddit.ts`
   (entrada e `toJob`) muda; o resto do fluxo não sabe qual ator é. Escolher
   um ator de Reddit que cobre só por resultado e leia `/new` sem
   comentários.

O alerta do PR 5 avisa se o Reddit falhar ou passar do custo esperado.

## Fluxo

Um cron diário (D9), sem polling:

1. **`/api/cron/jobs-collect`** (`vercel.json`, `0 11 * * *` e
   `0 21 * * *` = 08:00 e 18:00 em Brasília; `isCronAuthorized`, `maxDuration = 300`):
   - abre uma linha em `job_source_runs` por fonte ligada em `JOBS_SOURCES`;
   - YT Jobs e Himalayas: busca, `toJob`, merge. O detalhe do YT Jobs tem
     orçamento de tempo; o que não couber fica para o dia seguinte;
   - Apify: dispara cada ator pela API REST
     (`POST /v2/acts/{actor}/runs`) com webhook ad hoc para
     `/api/webhooks/apify`, nos eventos de sucesso, falha, timeout e aborto.
     Guarda o `apify_run_id`.
   - Para onde o webhook volta: `NEXT_PUBLIC_SITE_URL` em produção. No
     preview (develop), sem ela, o endereço fixo da branch
     (`VERCEL_BRANCH_URL`), com `x-vercel-protection-bypass` na URL quando
     existe `VERCEL_AUTOMATION_BYPASS_SECRET`; sem isso, a proteção do preview
     devolveria 401 ao Apify. A Vercel não roda cron em preview: lá a coleta
     é disparada à mão.
   - **Fila (`lib/job-board/queue.ts` e `dispatch.ts`):** cada busca entra
     em `job_source_runs` como `queued`, com `actor_id`, `run_input` e
     `run_options`, e só depois é disparada. Com `APIFY_FREE_TIER=true`
     (plano grátis, 5 execuções simultâneas) saem 5 por vez e cada webhook
     libera a próxima; a coleta completa leva uns 10 a 20 min. Sem a variável
     (plano pago), saem todas de uma vez. Se o Apify recusar por limite de
     execuções ou de memória, a busca volta para a fila em vez de falhar.
     Coleta repetida não enfileira de novo uma fonte com busca na fila ou
     rodando. Busca que não sai da fila em 20 h vira `failed`.
2. **`/api/webhooks/apify`**: responde 200 na hora e processa em `after()`.
   - Confere `APIFY_WEBHOOK_SECRET`. Usa o payload só como aviso: busca a
     execução na API do Apify com o nosso token e só segue se o
     `apify_run_id` estiver em `job_source_runs` com status `running`. Isso
     torna o reenvio do webhook idempotente.
   - Baixa o dataset (`/v2/datasets/{id}/items?clean=true`), aplica `toJob`,
     faz o merge e fecha a execução com `fetched`, `new_jobs` e `cost_usd`
     (quando o Apify informar).
   - Execução que estourou o próprio limite ainda tem dataset: guarda o que
     veio, marca `timed_out` e **não fecha** as vagas da fonte.
   - Depois dispara a próxima busca da fila (mesmo se esta falhou) e chama a
     triagem do que está pendente (PR 3).

Sem dependência nova: o Apify é chamado por `fetch` em
`lib/job-board/apify.ts`.

## Merge (`lib/job-board/store.ts`)

- `upsert` por `id`: vaga nova ganha `first_seen = now()`; a que já existe
  atualiza `last_seen` e mantém o texto original e a triagem, para a IA não
  ler de novo.
- Recalcula `is_open` e `closes_at` pela regra de abertura do PR 1.
- Listagem completa com execução `ok`: fecha as vagas da fonte com
  `last_seen < started_at`.
- Atualiza `job_board_status` (`updated_at`, `checked`, `counts`).

## Testes

- `tests/unit/job-board-sources.test.ts`: um `toJob` por fonte, com fixtures
  em `tests/unit/fixtures/job-board/`. As fixtures são respostas reais
  recortadas, sem nomes ou e-mails de pessoas.
- Merge: vaga já triada não volta para a fila; fonte com falha não fecha
  vagas; webhook repetido não duplica nada.
- Webhook com segredo errado ou `apify_run_id` desconhecido devolve 401 ou é
  ignorado.

## Checklist

- [ ] `sources/*` com `toJob` e fixtures
- [ ] `apify.ts`, cron, webhook e merge
- [ ] Cron no `vercel.json` e variáveis no `.env.local.example`
- [ ] Reddit: 3 dias no console do Apify com a entrada nova (duração, itens, custo)
- [ ] Rodar uma coleta no projeto de teste e conferir as contagens por fonte
