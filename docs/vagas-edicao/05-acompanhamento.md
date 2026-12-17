# 05. Acompanhamento no dashboard

**Objetivo:** o time vê se a coleta rodou, quanto custou e o que ficou
pendente, sem abrir o banco.

Branch: `feat/vagas-acompanhamento`.

## `/vagas` no `apps/dashboard`

- **Execuções**: as últimas por fonte (`job_source_runs`), com status, vagas
  lidas, novas, duração, erro e custo. Fonte que falhou 2 dias seguidos fica
  destacada.
- **Triagem**: pendentes, triadas hoje, com 3 falhas (com o motivo) e o
  custo da OpenRouter no mês.
- **Funil do dia**: coletadas → novas → triadas → `keep` → abertas ao
  Brasil → visíveis. Mostra onde as vagas estão sendo descartadas.
- **Ações** (servidor do dashboard chamando o `apps/web` com `CRON_SECRET`):
  "Rodar coleta agora", "Triar pendentes" (carga inicial) e "Retriar com o
  prompt atual" (para uma fonte ou para tudo).
- **Áreas com a página ligada**: lista com o criador, a data e quem ligou.

## Alerta

Se uma fonte falhar 2 dias seguidos, ou o total de visíveis cair mais de 50%
de um dia para o outro, manda um aviso no canal do time pelo
`DISCORD_ALERT_WEBHOOK_URL`, que já existe.

## Checklist

- [ ] Página `/vagas` com execuções, triagem e funil
- [ ] Ações protegidas pela allowlist do admin
- [ ] Alerta no Discord do time
