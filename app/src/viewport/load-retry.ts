// One automatic reload after a module-load failure of the 3D view in the dev build (a stale dev-server cache heals itself on the
// next load). A flag in sessionStorage makes sure it happens once: it can never loop. Every storage access is guarded, so the
// guard also works (and then never reloads) where storage is refused.
const KEY = "hc.viewport.autoReloaded";

/** True exactly once per session: the flag is set by this call. False when it was set before or storage cannot be used. */
export function claimAutoReload(storage?: Pick<Storage, "getItem" | "setItem">): boolean {
  try {
    const store = storage ?? window.sessionStorage;
    if (store.getItem(KEY) !== null) return false;
    store.setItem(KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/** The view started: a later load failure may reload once again. */
export function clearAutoReload(storage?: Pick<Storage, "removeItem">): void {
  try {
    (storage ?? window.sessionStorage).removeItem(KEY);
  } catch {
    // no storage: nothing to clear
  }
}
