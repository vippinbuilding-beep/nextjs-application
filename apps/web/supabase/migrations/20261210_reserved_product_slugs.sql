-- Reserva os caminhos da área de membros dentro de `/@{slug}/...`.
--
-- `/@slug/membros` e `/@slug/eventos/...` são rotas estáticas em
-- `app/[creator]` e ganham do `[product]`: um produto com esses slugs ficaria
-- inacessível. O gerador (`claimProductSlug` em lib/profile/slug-server.ts) já
-- pula esses valores; esta constraint é a guarda final.
--
-- NOT VALID: vale para toda escrita nova sem travar a migration se já houver
-- algum produto antigo com um desses slugs.

alter table public.products
  drop constraint if exists products_slug_not_reserved;
alter table public.products
  add constraint products_slug_not_reserved
  check (slug is null or slug not in ('membros', 'eventos'))
  not valid;
