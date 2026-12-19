export function getCreatorProfileBlocks(
  areaStatus: string | null | undefined,
  productCount: number,
  linkCount: number,
  isOwner: boolean
) {
  const showFeed = productCount > 0 || linkCount > 0;
  return {
    showArea: areaStatus === "active",
    showFeed,
    showInvite: isOwner && !showFeed,
  };
}

/**
 * Text of the member area button on the profile: an invite to subscribe only
 * for whoever has no access yet (the owner and active members just enter).
 */
export function areaCallToAction(lowestPriceLabel: string | null, hasAccess: boolean): string {
  if (hasAccess || lowestPriceLabel === null) return "Entrar na área";
  return `Assinar a partir de ${lowestPriceLabel}/mês`;
}
