-- Trava do saque por criador (issue #25, PR 7).
--
-- O saque lê o que está pendente, manda o Pix e só depois marca como
-- repassado. Dois saques ao mesmo tempo (cliques repetidos, ou o saque manual
-- junto com as novas tentativas do cron) liam o mesmo saldo e mandavam dois
-- Pix. Agora cada saque reserva o criador inserindo uma linha aqui; quem não
-- consegue inserir desiste. Uma reserva velha (a função caiu no meio) pode
-- ser retomada depois de alguns minutos.

create table if not exists public.creator_payout_locks (
  creator_id uuid        primary key references public.profiles (id) on delete cascade,
  locked_at  timestamptz not null default now()
);

-- Só o servidor (service role).
revoke all on public.creator_payout_locks from anon, authenticated;
grant all on public.creator_payout_locks to service_role;
alter table public.creator_payout_locks enable row level security;
