/**
 * Texto da seção de planos para quem cancelou a assinatura e ainda tem
 * acesso. Os dias que faltam só passam para o mesmo plano, se ele ainda está
 * à venda, e só se ainda há período pago (a carência de quem estava em
 * atraso não conta).
 */
export function resubscribeDescription(input: {
  accessUntilLabel: string | null;
  currentPlanAvailable: boolean;
  hasPaidDaysLeft: boolean;
}): string {
  const access = `Sua assinatura foi cancelada e o acesso continua${
    input.accessUntilLabel ? ` até ${input.accessUntilLabel}` : " até o fim do período"
  }.`;
  if (!input.currentPlanAvailable) {
    return `${access} Seu plano não está mais disponível; você poderá assinar outro quando esse acesso acabar.`;
  }
  if (input.hasPaidDaysLeft) {
    return `${access} Se assinar o mesmo plano de novo agora (mensal ou anual), os dias pagos que faltam são somados ao novo período.`;
  }
  return `${access} Você pode assinar o mesmo plano de novo agora (mensal ou anual).`;
}
