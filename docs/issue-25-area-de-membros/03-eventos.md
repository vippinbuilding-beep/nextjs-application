# 03. Eventos

**Objetivo:** o criador agenda eventos com link do Google Meet; o link só sai
para quem tem acesso e a partir de 15 min antes; lembretes e `.ics`.

Branch: `feat/area-de-membros-eventos` (sai da `feat/area-de-membros-comunidade`:
a agenda usa a casca da comunidade e a migration de notificações precisa da
lista de tipos do PR 2).

## O que mudou em relação ao plano

- **Link do Meet por Route Handler, não RPC** (o projeto tirou as RPCs
  `security definer` do schema público): `GET /api/member-events/[id]/meet`
  confere acesso (dono, ou membership ativa no plano certo) e a janela
  (15 min antes até 1 h depois do fim) e lê `event_private_links` com a
  service role. Sem acesso: 404. O dono recebe o link sempre.
- **Sem `claim_event_slug`:** o slug é único por área e só o dono escreve, então
  o repositório gera `titulo`, `titulo-2`... e tenta de novo se o índice único
  `(area_id, slug)` acusar corrida.
- **Sem status `done`:** "Anteriores" sai do horário (`starts_at + duração`).
  `status` é só `scheduled` | `cancelled`, e cancelado não volta.
- **Lembretes no `pg_cron`** (a Vercel do projeto só roda cron 1x/dia):
  `private.send_event_reminders()` a cada 5 min, idempotente
  (`update ... where *_sent_at is null returning` no mesmo comando que cria as
  notificações). Sem rota `api/cron/event-reminders`.
- **Notificações extras:** `event_created` (sai sempre que a área está
  publicada) e `event_cancelled`. O lembrete de 24 h não sai se o evento foi
  criado ou remarcado para dentro das próximas 24 h (o aviso de evento novo já
  cobre). O de 15 min também vai para o criador. Remarcar zera os lembretes.
- **Grants por coluna em `events`:** o browser não escreve `reminder_*_sent_at`
  nem `cancelled_at`.
- **Rotas do membro dentro da casca da comunidade:** `[creator]/membros/(area)/`
  agrupa `comunidade/` e `agenda/` sob o mesmo layout. Agenda em
  `/@slug/membros/agenda` e evento em `/@slug/membros/agenda/{evento}` (a página
  pública de venda do PR 5 continua em `/@slug/eventos/{evento}`).
- **Capa** no bucket `member-areas` (`{criador}/{area}/events/{evento}/...`),
  servida por `/api/member-events/[id]/cover` só para quem tem acesso
  (`<Image unoptimized>`, porque o otimizador não leva o cookie).
- **Fuso:** o criador digita no horário de Brasília (UTC-3 fixo, sem horário de
  verão desde 2019); o membro vê no fuso do aparelho, com aviso quando é outro.

## Feito

### Banco
- [x] `20261217_events.sql`: `events` (CHECKs de título, descrição, duração
      15–600, slug, status; trigger com planos da mesma área, capa na pasta do
      criador, cancelado final, remarcar zera lembretes), RLS (lê com
      `has_membership_access(area, plan_ids)`, escreve só o dono, sem delete),
      `event_private_links` (só o dono lê/escreve; CHECK do `meet.google.com`).
- [x] `20261218_event_notification_types.sql`: tipos `event_created`,
      `event_cancelled`, `event_reminder_24h`, `event_reminder_15m`,
      `event_recording_ready` (+ `platform_sale` da develop na lista),
      triggers de criado/cancelado, `send_event_reminders` + `pg_cron`.

### Core / Supabase
- [x] `@vippin/core/models/member-event`, `@vippin/core/domain/member-event`
      (limites, fases, janela do link, slug, fuso de Brasília, validação do Meet).
- [x] `MemberEventRepository` + `SupabaseMemberEventRepository` (`memberEventRepository`).
- [x] `NotificationType` com os tipos novos (e conserto do `;` que sobrou no
      merge da develop).

### Rotas
- [x] `GET /api/member-events/[id]/meet`, `GET .../ics`, `GET .../cover`,
      `POST .../upload-url` (`lib/member-events/events-server.ts`, `ics.ts`).

### UI
- [x] Painel: botão "Eventos" em `/painel/membros`; `/painel/membros/eventos`
      (próximos e anteriores), `/novo` e `/[id]` (capa, título, descrição, data e
      hora de Brasília, duração, link do Meet, planos; cancelar com confirmação).
- [x] Área do membro: "Agenda" no topo da lista de canais; agenda com
      "Próximos" e "Anteriores"; página do evento com capa, horário local,
      contagem, "Entrar no Meet" (desabilitado com "O link libera 15 minutos
      antes, às HH:MM"), "Adicionar à agenda" (`.ics`) e selo "Ao vivo".
- [x] "Ver agenda" na página dos planos (membro e dono).

### Testes
- [x] `apps/web/supabase/tests/events_rls.sql` (rodar no SQL Editor; termina em `rollback`).
- [x] Ensaio no projeto de dev (as duas migrations + `events_rls.sql` numa
      transação desfeita no fim): tudo passou em 02/12.

## Falta antes do merge

- [ ] `pg_cron`: a migration faz `create extension pg_cron`; conferir no
      Dashboard (Database → Extensions) do projeto de produção e, depois do
      push, `select * from cron.job where jobname = 'event-reminders'`.
- [ ] Teste manual com criador e dois membros (planos diferentes):
  - [ ] Membro de outro plano não vê o evento restrito e recebe 404 em
        `/api/member-events/{id}/meet`.
  - [ ] Membro vê "O link libera..." antes de T-15 min e o botão depois.
  - [ ] Aviso de evento novo, lembretes de 24 h e 15 min chegam uma vez só.
  - [ ] Cancelar avisa os membros e o evento fica riscado na agenda.
  - [ ] `.ics` importa certo no Google Agenda e no Calendário do iOS.
- [ ] Conferir claro/escuro e celular (agenda, página do evento, formulário).
