-- Reserva de saque presa (issue #25, PR 7).
--
-- Antes de mandar o Pix, o saque grava a intenção na reserva do criador
-- (`stuck_transfer_id = 'sending:<externalId>'`) e só a limpa quando o
-- resultado foi registrado. Se o Pix saiu e os itens não puderam ser
-- marcados, fica o id da transferência; se a resposta da AbacatePay não foi
-- clara, `unknown:<externalId>`. Com o campo preenchido, a reserva não expira
-- nem é liberada: nenhum saque novo até a equipe conferir e apagar a linha.

alter table public.creator_payout_locks
  add column if not exists stuck_transfer_id text;
