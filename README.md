# Vippin

Plataforma para criadores venderem produtos físicos pelo próprio link
(`/@{slug}`), com pagamento via PIX (AbacatePay), frete pela Melhor Envio e
repasse ao criador com retenção até a entrega.

## Stack

- [Next.js 15](https://nextjs.org/) (App Router, Turbopack) + React 19 + TypeScript
- [Tailwind CSS v4](https://tailwindcss.com/) + [shadcn/ui](https://ui.shadcn.com/) (new-york) + `lucide-react`
- [Motion](https://motion.dev/) para animações (carregado sob demanda)
- [Supabase](https://supabase.com/): Auth (Google OAuth), Postgres com RLS e Storage
- [AbacatePay](https://abacatepay.com/) (PIX) e [Melhor Envio](https://melhorenvio.com.br/) (frete e etiquetas)
- Monorepo com **pnpm workspaces** + **Turborepo**

## Estrutura

```
apps/
  web/        -> @vippin/web        app principal (vitrine, produtos, checkout, painel do criador)
  dashboard/  -> @vippin/dashboard  painel administrativo (porta 3001)
packages/
  core/       -> @vippin/core       modelos, regras de domínio e interfaces de repositório
  supabase/   -> @vippin/supabase   implementações Supabase/AbacatePay, clients e factory
  ui/         -> @vippin/ui         primitivos shadcn, design tokens e kit de movimento
  config/     -> @vippin/config     tsconfig base e eslint compartilhado
docs/         documentação de fluxos (ex.: produtos-fisicos.md)
```

Os pacotes são consumidos como TypeScript-fonte (sem build) via subpaths
(`@vippin/core/models/user`, `@vippin/ui/button`...), por isso cada app os lista
em `transpilePackages` no `next.config.mjs`.

## Como rodar

Pré-requisitos: Node 24 (ver `mise.toml`), pnpm e a
[Supabase CLI](https://supabase.com/docs/guides/cli).

### 1. Instalar dependências

```bash
pnpm install
```

### 2. Variáveis de ambiente

Cada app tem seu próprio template comentado:

```bash
cp apps/web/.env.local.example apps/web/.env.local
cp apps/dashboard/.env.local.example apps/dashboard/.env.local
```

O mínimo para subir o `apps/web` é `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` e
`NEXT_PUBLIC_SITE_URL`. Pagamentos, frete, cron e alertas têm suas próprias
variáveis, explicadas no arquivo de exemplo. Em desenvolvimento dá para simular
as integrações externas com `ABACATEPAY_DEV_MODE=true` e `MELHOR_ENVIO_MOCK=true`.

A `SUPABASE_SERVICE_ROLE_KEY` e os demais segredos ficam **só no servidor**
(nunca com prefixo `NEXT_PUBLIC_`).

### 3. Supabase

1. Habilite o provider **Google** em Authentication → Providers.
2. Adicione as URLs de callback à allowlist de Redirect URLs:
   `http://localhost:3000/auth/callback` (web) e
   `http://localhost:3001/auth/callback` (dashboard).
3. Aplique as migrations (`apps/web/supabase/migrations/`):

   ```bash
   cd apps/web && supabase db push
   ```

4. Para acessar o dashboard, cadastre o primeiro admin no SQL editor:

   ```sql
   insert into public.admin_users (email) values ('voce@exemplo.com');
   ```

### 4. Servidor de desenvolvimento

```bash
pnpm dev            # todos os apps
pnpm dev:web        # só o app principal -> http://localhost:3000
pnpm dev:dashboard  # só o painel admin  -> http://localhost:3001
```

## Scripts (raiz)

| Comando              | Descrição                               |
| -------------------- | --------------------------------------- |
| `pnpm dev`           | Sobe todos os apps em modo dev (turbo)  |
| `pnpm dev:web`       | Sobe só o `apps/web`                    |
| `pnpm dev:dashboard` | Sobe só o `apps/dashboard`              |
| `pnpm build`         | Build de produção                       |
| `pnpm lint`          | ESLint em todos os pacotes              |
| `pnpm typecheck`     | `tsc --noEmit` em todos os pacotes      |

Antes de abrir um PR, `pnpm lint` e `pnpm typecheck` precisam passar.

## Arquitetura de dados

A UI nunca fala com o Supabase direto; ela depende de interfaces
(repository pattern):

```
@vippin/core (modelos + interfaces)
  -> @vippin/supabase/infrastructure/supabase (implementações)
  -> @vippin/supabase/factories/repository-factory (composição)
  -> UI
```

```ts
import { productRepository } from "@vippin/supabase/factories/repository-factory";
```

Server Components e Route Handlers podem usar `createSupabaseServerClient`
(`@vippin/supabase/client/server`) para leituras públicas e checagem de auth.
Como o browser usa a anon key, toda tabela tem RLS e CHECK constraints; arquivos
do bucket privado `products` só são servidos por signed URLs geradas nas rotas
`apps/web/src/app/api/products/[id]/*`.

Preços são sempre salvos em centavos e formatados na borda da UI com
`@vippin/core/domain/money`.

## Deploy

Vercel, um projeto por app, com o **Root Directory** apontando para `apps/web`
ou `apps/dashboard`.

## Mais detalhes

- [`CLAUDE.md`](./CLAUDE.md): convenções de UI ("Espectro 2"), movimento, dados,
  Supabase, formulários e rotas.
- [`docs/produtos-fisicos.md`](./docs/produtos-fisicos.md): fluxo de produto
  físico, frete, escrow e repasse.
