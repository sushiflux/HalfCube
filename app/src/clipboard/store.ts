// The program's own clipboard for Ctrl+C / Ctrl+V. It holds WHAT was copied, never the copy itself: the ids of the bodies, the component of a part, or the ids of the
// sketch elements and the sketch they belong to. A paste reads those from the document as it is then ("the copy refers to the state at the time of pasting"),
// so a body that was changed after Ctrl+C is pasted as it is now, and one that is gone is named in a calm message instead of pasting stale geometry.
//
// Why not the Windows clipboard: what is copied are references into the open document, not data that means anything outside it, and a copy of a body in the
// feature history must be a timeline step (a `move` step with copy), which only the program can make. The Windows clipboard would also let a paste in one
// window or document reach ids of another. So the clipboard is empty after another document is opened or created, and it is not written to the system.
import type { DocumentStore } from "../document/store.ts";

export type ClipboardContent =
  /** Whole bodies: their ids, and their names as they were when copied (for the message when they are gone). */
  | { kind: "bodies"; ids: readonly string[]; names: readonly string[] }
  /** A whole part, which a paste puts in once more: its component, its name when it was copied, and the place that was copied (the ids of the occurrences on the way). */
  | { kind: "part"; component: string; name: string; path: string }
  /** Sketch elements of one sketch (the points, curves and patterns the selection stood for). */
  | { kind: "sketch"; sketchId: string; ids: readonly string[] };

export class ClipboardStore {
  private content: ClipboardContent | null = null;
  private readonly listeners = new Set<() => void>();

  get = (): ClipboardContent | null => this.content;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Puts something on the clipboard; what was there is gone. */
  set(content: ClipboardContent): void {
    this.content = content;
    this.emit();
  }

  clear(): void {
    if (this.content === null) return;
    this.content = null;
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}

const stores = new WeakMap<DocumentStore, ClipboardStore>();

/**
 * The clipboard of a document store: one per store, made on first use, emptied when the store loads another document (open, new). Commands and the window
 * reach the same one through the store they both have.
 */
export function clipboardOf(document: DocumentStore): ClipboardStore {
  let store = stores.get(document);
  if (!store) {
    const made = new ClipboardStore();
    document.subscribe(() => {
      if (document.lastChange === "load") made.clear();
    });
    stores.set(document, made);
    store = made;
  }
  return store;
}
