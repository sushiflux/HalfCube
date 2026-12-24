// Which rows of the browser tree are open survives a reload of the page, like the working document (autosave.ts): kept in the tab's session storage with the id of
// the document it belongs to, so another document starts with its own rows. Pure but for the storage, tested in Node.
import { branding } from "../../branding.ts";
import type { SessionStorageLike } from "./autosave.ts";

export const treeMemoryKey = `${branding.slug}.session.tree`;
/** More open rows than this are not kept: the memory is a convenience and must never fill the storage the document needs. */
const MAX_ROWS = 2000;

const storage = (): SessionStorageLike | undefined => {
  try {
    return typeof sessionStorage === "undefined" ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
};

/** The open rows kept for this document, or null when there are none. */
export function loadOpenRows(documentId: string, store: SessionStorageLike | undefined = storage()): string[] | null {
  try {
    const kept = JSON.parse(store?.getItem(treeMemoryKey) ?? "null") as { document?: unknown; rows?: unknown } | null;
    if (kept?.document !== documentId || !Array.isArray(kept.rows)) return null;
    return kept.rows.filter((row): row is string => typeof row === "string");
  } catch {
    return null;
  }
}

export function saveOpenRows(documentId: string, rows: Iterable<string>, store: SessionStorageLike | undefined = storage()): void {
  try {
    const list = [...rows];
    if (list.length <= MAX_ROWS) store?.setItem(treeMemoryKey, JSON.stringify({ document: documentId, rows: list }));
  } catch {
    // No room: the tree starts with its usual rows next time.
  }
}
