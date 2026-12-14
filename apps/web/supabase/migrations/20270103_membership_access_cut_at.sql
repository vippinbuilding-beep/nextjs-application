-- Momento em que o criador cortou o acesso (issue #25, PR 7).
--
-- Reembolso ou disputa de uma assinatura recalcula o acesso pelos períodos
-- pagos das outras assinaturas da pessoa. Um período de antes de o criador
-- remover o membro não pode voltar a valer (o membro assinaria barato,
-- pediria o reembolso e recuperaria o acesso cortado). `canceled_at` é
-- limpo quando a pessoa assina de novo; este campo não.

alter table public.memberships
  add column if not exists access_cut_at timestamptz;
