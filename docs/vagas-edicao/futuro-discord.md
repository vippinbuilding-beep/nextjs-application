# Depois: fonte Discord

> **Adiado.** Fica fora do MVP. Este é o estudo de como fazer quando voltar;
> os números de PR e de migration citados aqui são da primeira versão do
> plano e precisam ser revistos.

**Objetivo:** ler as vagas postadas em servidores de edição de vídeo
parceiros e tratá-las como qualquer outra fonte (merge, triagem, regras).

Branch: `feat/vagas-discord`.

## Por que um bot próprio, e não um ator pronto do Apify

Os scrapers de Discord da loja do Apify usam o **token de uma conta pessoal**
("self-bot"). Os termos do Discord proíbem isso, e a conta pode ser banida.
O SME também descartou essa via. Por isso o Discord entra com um **bot
oficial**, que só lê os servidores em que um admin do servidor o adicionou.

Esse caminho também é o mais simples: a API REST do Discord devolve o
histórico de um canal, então o bot **não precisa ficar conectado** ao
gateway. O cron diário lê o que chegou desde a última leitura, e não há
processo rodando o tempo todo, o que a Vercel nem permitiria.

Alternativa: empacotar a mesma leitura como um ator nosso no Apify, como o
SME fez. Só vale a pena se quisermos todas as fontes passando pelo Apify. Seria
mais um deploy para manter, sem ganho de custo, porque a leitura é leve.

## Configuração (uma vez)

1. Criar o app "Vippin Vagas" no Discord Developer Portal, com um bot.
   - Ligar o **Message Content Intent**. Ele é privilegiado e, sem ele, o
     conteúdo das mensagens vem vazio. Até 100 servidores basta ligar no
     portal; acima disso, o Discord exige verificação do bot.
   - Bot privado (não público), para só a Vippin gerar o convite.
2. Guardar `DISCORD_JOBS_BOT_TOKEN` e `DISCORD_JOBS_CLIENT_ID` na Vercel.
3. Link de convite com o mínimo de permissões, só ver canais e ler o
   histórico (`66560` = View Channel + Read Message History):
   `https://discord.com/oauth2/authorize?client_id=<id>&scope=bot&permissions=66560`
4. O admin do servidor parceiro aceita o convite. Fica combinado com ele que
   as vagas do servidor aparecem na Vippin, com link de volta para o servidor.

## Banco: `20270112_job_discord_channels.sql`

```sql
create table public.job_discord_channels (
  channel_id      text primary key,
  guild_id        text not null,
  guild_name      text not null,
  channel_name    text not null,
  kind            text not null check (kind in ('text', 'announcement', 'forum')),
  enabled         boolean not null default false,
  invite_url      text check (invite_url is null or invite_url like 'https://discord.gg/%'
                                                  or invite_url like 'https://discord.com/invite/%'),
  last_message_id text,          -- cursor (snowflake) da última leitura
  last_read_at    timestamptz,
  created_at      timestamptz not null default now()
);
```

RLS ligada e sem policy: só a service role lê e escreve (cron e dashboard).

## Escolher os canais (dashboard)

No `apps/dashboard`, em `/vagas/discord`:

- "Sincronizar servidores": lista os servidores do bot
  (`GET /users/@me/guilds`) e os canais de cada um
  (`GET /guilds/{id}/channels`, tipos 0 texto, 5 anúncio e 15 fórum) e faz
  `upsert` em `job_discord_channels`, com `enabled = false`.
- O admin liga **só os canais de vagas** (ex.: `#vagas`, `#contratando`).
  Ler todos os canais, como o SME fazia, enche a triagem de conversa e gasta
  IA à toa.
- Um campo para o convite do servidor (`invite_url`), usado no "Aplicar".

## Leitura (`lib/job-board/sources/discord.ts`)

Roda dentro de `/api/cron/jobs-collect`, com orçamento de tempo próprio.

- **Texto e anúncio:** `GET /channels/{id}/messages?after={last_message_id}&limit=100`,
  repetindo até vir vazio. Sem cursor (primeira vez), começa pelo snowflake de
  21 dias atrás. Salva o novo `last_message_id` ao fim de cada canal, para uma
  falha no meio não repetir o que já foi lido.
- **Fórum:** cada post é uma thread. Threads ativas por
  `GET /guilds/{guild}/threads/active` (filtradas pelo `parent_id`) e
  arquivadas por `GET /channels/{forum}/threads/archived/public`. A mensagem
  inicial tem o mesmo id da thread
  (`GET /channels/{thread}/messages/{thread}`). Título = nome da thread; tags
  aplicadas do fórum viram `hints`.
- **Limite de requisições:** respeitar `429` com `retry_after` e os cabeçalhos
  `X-RateLimit-*`. Com poucos canais por dia, fica longe do limite.

### `toJob` da mensagem

| Campo | Valor |
|-------|-------|
| `id` | `discord-<message_id>` |
| `url` | `https://discord.com/channels/<guild>/<channel>/<message>` |
| `postedAt` | `timestamp` da mensagem |
| `rawTitle` | nome da thread (fórum) ou a primeira linha do texto |
| `rawText` | conteúdo + títulos e descrições de embeds |
| `employer` | `global_name` do autor e a foto em `cdn.discordapp.com` (https) |
| `hints` | nome do servidor e do canal, tags do fórum |

Descarta: mensagem de bot ou de sistema, resposta a outra mensagem, menos de
60 caracteres (`MIN_POST_CHARS`). O resto a triagem decide (`keep`). A fonte é
do tipo janela: aberta por 21 dias a partir do post.

### "Aplicar" no Discord

O link da mensagem só abre para quem está no servidor. No cartão de vaga do
Discord, o botão vira "Ver no Discord" e, se o canal tiver `invite_url`, aparece
um link "Entrar no servidor" ao lado.

## Testes

- `toJob` com fixtures de mensagem comum, post de fórum, mensagem com embed,
  resposta (descartada) e bot (descartada).
- Cursor: uma leitura interrompida no meio continua de onde parou, sem
  duplicar.
- 429: espera o `retry_after` e tenta de novo, sem estourar o orçamento.

## Checklist

- [ ] App e bot criados, intent ligada, variáveis na Vercel
- [ ] Migration e tela de canais no dashboard
- [ ] Leitura incremental no cron
- [ ] Primeiro servidor parceiro com o bot e um canal ligado
