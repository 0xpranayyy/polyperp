const key = (id: number) => `perpsx:announcement:hidden:${id}`;

/** Dismissals are scoped to an announcement ID, so newly published copy is visible. */
export function isAnnouncementDismissed(storage: Pick<Storage, 'getItem'>, id: number): boolean {
  try { return storage.getItem(key(id)) === '1'; }
  catch { return false; }
}

/** Returns false when browser storage is unavailable; the caller still hides it for this view. */
export function rememberAnnouncementDismissal(storage: Pick<Storage, 'setItem'>, id: number): boolean {
  try { storage.setItem(key(id), '1'); return true; }
  catch { return false; }
}
