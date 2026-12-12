# 00. Decisões em aberto

Fechar com o time antes do PR indicado. Registre a resposta aqui.

| ID | Tema | Status | Bloqueia | Proposta / resposta |
|----|------|--------|----------|---------------------|
| D1 | Cobrança recorrente | **Adiada** | — | Não modelar fatura nem cron. Só `memberships.active_until`. Botão "Assinar" = "Em breve". |
| D2 | Como a gravação chega | Sugestão aceita? | PR 4 | **(a)** criador baixa do Drive e faz upload na Vippin + guia de gravação (Meet e OBS). (b) Drive API fica para v2. |
| D3 | Hospedagem/player | Recomendado | PR 4 | Supabase Storage, bucket privado, signed URL curta por Route Handler, upload TUS, MP4 H.264, teto 2 GB. Exige plano Pro (ajustar limite global no Dashboard + `file_size_limit` do bucket). |
| D4 | Taxa na venda avulsa | **Aberta** | PR 5 | Telas mostram só o preço. Se sair antes do saque único: usar a regra de repasse atual e gravar a taxa por lançamento (`platform_fee_cents`, `creator_amount_cents`). |
| D5 | E-mail de lembrete | **Aberta** | PR 3 (parcial) | MVP só sininho. Se aprovado, definir provedor (hoje não há envio de e-mail). |
| D6 | Reembolso da gravação | **Aberta** | PR 5 | Proposta: sem arrependimento após o primeiro play (conteúdo digital acessado); reembolso manual pela equipe antes disso. Validar com jurídico. |
| D7 | Limites | **Adotada (provisória)** | — | Implementado como proposto nos PRs 1 e 2: até 5 planos por área, 30 canais, 10 imagens por post, 10 MB por imagem, post até 4000 caracteres, nome de canal até 32. Viram constantes em `@vippin/core/domain/member-area.ts` e CHECKs no banco. |

## Dependência: saque único

- Se o saque único **já existir** quando o PR 5 sair: compra de gravação entra no
  histórico como lançamento bruto (tipo `recording_sale`, evento, comprador, data).
- Se **não existir**: aplicar a regra atual (`SaleFeeConfig` em
  `@vippin/core/domain/shipping`) e gravar a taxa por compra para o histórico
  do saque mostrar depois.
