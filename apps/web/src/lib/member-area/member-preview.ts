/**
 * "Ver como membro": the creator browses their own area without the creator
 * tools. Kept per area in sessionStorage so it survives moving between tabs
 * and ends when the browser tab closes.
 */
export function memberPreviewStorageKey(areaId: string): string {
  return `vippin:member-preview:${areaId}`;
}

/** Owner tools show only for the real owner outside the member preview. */
export function effectiveIsOwner(isRealOwner: boolean, previewAsMember: boolean): boolean {
  return isRealOwner && !previewAsMember;
}

/** Reads the stored flag; anything but "1" (or no storage) is off. */
export function readMemberPreview(storage: Pick<Storage, "getItem"> | undefined, areaId: string): boolean {
  try {
    return storage?.getItem(memberPreviewStorageKey(areaId)) === "1";
  } catch {
    return false;
  }
}
