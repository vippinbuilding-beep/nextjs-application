# 06. Testes de RLS e critérios de aceite

A issue exige provar que **a API do Supabase direto** não vaza nada. Testar com
a anon key + JWT de usuários diferentes, não só pela UI.

## 1. Como testar as policies

- [ ] Script (ex.: `apps/web/scripts/rls/member-area.ts`, rodado com `tsx`) ou
      SQL no editor do Supabase com
      `set local role authenticated; set local request.jwt.claims = '{"sub":"<uuid>"}';`.
- [ ] Usuários de teste: **criador**, **membro plano A**, **membro plano B**,
      **membro expirado** (`active_until` no passado), **membro cancelado**,
      **comprador avulso**, **não membro**, **anônimo**.

## 2. Matriz

| Recurso | Criador | Membro A | Membro B | Expirado/Cancelado | Comprador avulso | Não membro | Anon |
|---------|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `member_areas` ativa | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `member_plans` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `memberships` (de outros) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| canal geral | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| canal só plano A | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| posts do canal A | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| postar em `#avisos` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `get_event_meet_link` (na janela) | ✅ | ✅* | ✅* | ❌ | ❌ | ❌ | ❌ |
| `event_private_links` direto | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `/api/recordings/[id]/media` | ✅ | ✅* | ✅* | ❌ | ✅ (só a comprada) | ❌ | ❌ |
| objeto no bucket `recordings` | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| inserir em `memberships` | ✅ (RPC) | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| inserir em `recording_purchases` | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |

\* conforme `plan_ids` do evento.

Também:
- [ ] Realtime: membro B não recebe `INSERT` de post do canal A.
- [ ] Menção a um não membro não cria notificação nem vaza o texto.
- [ ] Membro removido com o canal aberto para de receber eventos do realtime
      (reconectar/recarregar é aceitável; documentar o comportamento).

## 3. Roteiro dos critérios de aceite da issue

- [ ] Criador cria área, plano e canal; adiciona usuário à mão; usuário vê o
      canal. Removido, deixa de ver.
- [ ] Não membro não lê posts nem vê o link do Meet, nem pela API direta.
- [ ] Membro com `active_until` no passado ou status ≠ `ativa` não acessa nada.
- [ ] Post novo aparece em tempo real para outro membro com o canal aberto.
- [ ] Criador apaga o post de um membro e ele some para todos.
- [ ] Evento criado → link liberado só perto do início → gravação anexada →
      membro assiste ao replay.
- [ ] Não membro compra a gravação avulsa, assiste e não ganha acesso à comunidade.
- [ ] Vídeo não abre por URL direta do Storage nem por link compartilhado sem sessão.
- [ ] `pnpm lint` e `pnpm typecheck` passam.

## 4. Checklist de UI (cada PR)

- [ ] Tema claro e escuro.
- [ ] Celular: canais em gaveta, composer acessível com teclado aberto.
- [ ] `LayoutBackground` + `PageShell`/`PageHeader`/`Section`; `Card` só onde precisa.
- [ ] Rotas dinâmicas com `loading.tsx` (`PageSkeleton`).
- [ ] Sem `uppercase`, sem `transition-all`, sem animação de entrada no carregamento.
- [ ] Motion só via `@vippin/ui/lib/motion` e `next/dynamic`; conferir tamanho no `next build`.
- [ ] Textos em pt-BR.
