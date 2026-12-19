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
