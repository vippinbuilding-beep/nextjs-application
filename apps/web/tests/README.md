# Testes do apps/web

Testes de regressão das assinaturas da área de membros. Cada cenário vem de
um bug achado em revisão. Usam o executor nativo do Node (`node --test`),
sem dependência nova; o loader em `harness/` resolve os aliases do monorepo
(`@/`, `@vippin/*`).

## Unitários (sem banco)

```bash
pnpm --filter @vippin/web test
```

Regras puras: carência × novas tentativas, motivo do cancelamento, taxas,
cartão, decisão de "Pix falhou ou resultado desconhecido", assinatura e
parsing do webhook, e as requisições do gateway da AbacatePay (com `fetch`
falso: id na query, timeout só em leitura, respostas da sandbox). Rodam em qualquer máquina, sem `.env`.

## Integração (banco de teste + AbacatePay falsa)

```bash
VIPPIN_TEST_DB_REF=<ref do projeto Supabase de teste> pnpm --filter @vippin/web test:integration
```

- Usam o Supabase do `apps/web/.env.local` e **escrevem nele**. Por isso
  só rodam quando `VIPPIN_TEST_DB_REF` é igual ao ref da
  `NEXT_PUBLIC_SUPABASE_URL`. **Nunca aponte para produção.**
- Cada execução cria os próprios dados (criador com dados para receber,
  membro, área, plano, produto, assinaturas) e apaga tudo no fim.
- A AbacatePay e o Pix são falsos (`harness/fake-payment-factory.ts`): os
  testes controlam a assinatura devolvida, as falhas e os ganchos que
  simulam corridas (webhook chegando no meio de um cancelamento, função
  encerrada durante o Pix, saques em paralelo).
- Cobrem: início da assinatura (recusas, checkout reaproveitado, produto
  por preço), rota do webhook (autenticação, caixa de entrada, 503,
  repetido, falha), sync (ativação idempotente, falha de cobrança,
  cancelamento, renovação, valor divergente, duplicata, cancelamento que não
  chegou à AbacatePay), cancelamentos pelo membro e pelo criador, cron de
  conciliação (com escopo na área do teste e rodízio), saque, novas
  tentativas, reembolso, disputa e retenção do repasse.

## SQL (RLS, CHECKs, gatilhos)

Os arquivos de `apps/web/supabase/tests/*.sql` rodam no SQL Editor do
Supabase (ou `psql`) e terminam em `ROLLBACK`. Alguns contam linhas da
tabela inteira e esperam um banco limpo (branch do Supabase ou local).
