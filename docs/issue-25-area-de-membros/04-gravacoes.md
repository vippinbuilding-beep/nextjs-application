# 04. Gravações e replay

**Objetivo:** o criador anexa o MP4 do evento (upload retomável), e os membros
com acesso assistem dentro da plataforma. O vídeo nunca abre por URL do Storage.
Segue D2 (a) e D3 (Supabase Storage).

## 0. Pré-requisitos (infra)

- [ ] Supabase no plano **Pro** (Free limita 50 MB por arquivo).
- [ ] Dashboard → Project Settings → Storage: limite global ≥ 2 GB.
- [ ] Combinar com o time como acompanhar egress (ver D3, custo).

## 1. Banco

### `20261218_event_recordings.sql`
- [ ] Bucket privado `recordings`, `file_size_limit = 2147483648`,
      `allowed_mime_types = '{video/mp4}'`. Nome em
      `@vippin/supabase/constants/buckets`.
- [ ] Policies do Storage: insert só em `{userId}/...` do dono (TUS usa a
      sessão do usuário); **nenhum** select para `anon`/`authenticated`.
- [ ] Tabela `event_recordings`: `id`, `event_id` (unique), `storage_path`,
      `size_bytes`, `duration_seconds`, `mime_type`, `status`
      (`uploading` | `ready` | `failed`), `for_sale` (bool, default false),
      `price_cents` (nullable; CHECK `for_sale = false or price_cents > 0`),
      timestamps.
- [ ] RLS: select para `has_membership_access(area_id, plan_ids do evento)` e
      dono; escrita só do dono. (`for_sale`/`price_cents` usados no PR 5.)

## 2. Restaurar a base de mídia do `8f71a1b`

```bash
git show 8f71a1b^:apps/web/src/components/products/video-player.tsx > apps/web/src/components/recordings/video-player.tsx
git show "8f71a1b^:apps/web/src/app/api/products/[id]/media/route.ts"   # só referência para a rota nova
git show 8f71a1b^:apps/web/src/lib/security/media-token.ts > apps/web/src/lib/security/media-token.ts
```

- [ ] Ler os três arquivos e adaptar de "produto" para "gravação" (o
      `video-player` tem ~800 linhas; revisar movimento conforme CLAUDE.md e
      carregar com `next/dynamic`).
- [ ] Verificar o que mais o player importava (`lib/media-dimensions.ts` mudou
      nesse commit).

## 3. Rotas

- [ ] `POST api/recordings/[eventId]/upload` → valida dono, tamanho (≤ 2 GB) e
      tipo; cria/atualiza `event_recordings` com `status = 'uploading'` e
      devolve o caminho. O upload em si vai por **TUS** direto ao Storage
      (`/storage/v1/upload/resumable`, chunk de 6 MB) com `tus-js-client` ou
      `@uppy/tus` (dependência nova: conferir tamanho e só carregar na tela de
      upload).
- [ ] `POST api/recordings/[eventId]/complete` → confere o objeto no Storage
      (tamanho e mime via admin), marca `ready` e notifica membros
      (`event_recording_ready`).
- [ ] `GET api/recordings/[id]/media` → sessão obrigatória; acesso se
      `has_membership_access` **ou** compra avulsa paga (PR 5); gera signed URL
      curta (ex.: 60–120 s) com `@vippin/supabase/client/admin` e responde 302.
      Opcional: `media-token` para não repetir a checagem a cada Range.
- [ ] `Cache-Control: private, no-store` na resposta do redirect.

## 4. UI

- [ ] Página do evento (criador): bloco "Gravação" com upload retomável
      (barra de progresso em `scaleX`, pausar/retomar, retomar após recarregar).
- [ ] Guia "Como gravar": Meet (precisa Workspace pago; arquivo vai para o
      Drive do organizador; baixar e subir aqui) e alternativa OBS (MP4, H.264,
      1080p, configurações sugeridas). Texto em pt-BR, colapsável.
- [ ] Página do evento (membro): player quando `ready`; "Gravação em breve"
      antes disso.
- [ ] Aba "Anteriores" da agenda mostra quais eventos têm replay.

## 5. Pronto quando

- [ ] Upload de ~1,5 GB sobrevive a queda de rede/recarga.
- [ ] Arquivo não-MP4 ou > 2 GB é recusado no servidor.
- [ ] Membro assiste e consegue avançar/voltar (Range).
- [ ] URL do Storage montada à mão → 400/403; signed URL vencida → erro;
      `/api/recordings/[id]/media` sem sessão ou sem acesso → 401/403.
