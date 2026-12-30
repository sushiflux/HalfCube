// The working document survives a reload: it is kept in the tab's session storage (gone when the tab or window is closed)
// and read back at the next start of the page. It is a stop-gap until real files exist; nothing here is a save.
// Writing a large document takes long, so changes are written together a moment later (keepSessionDocument), not inside the change.
import { absoluteLabelsToRelative, documentProblems, numberNamesInDocument, serializeDocument } from "../../document/index.ts";
import type { ChangeKind } from "../../document/store.ts";
import { withWholeTexts } from "../../document/text.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { branding } from "../../branding.ts";

// The key names the working format: ".2" stores dimension labels relative to the measured geometry. A document under the
// older key (absolute label points) is converted once at the next start and moves to the new key.
export const sessionDocumentKey = `${branding.slug}.session.document.2`;
export const legacySessionDocumentKey = `${branding.slug}.session.document`;

export interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function storage(): SessionStorageLike | undefined {
  try {
    return typeof sessionStorage === "undefined" ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
}

function removeQuietly(store: SessionStorageLike, key: string): void {
  try {
    store.removeItem(key);
  } catch {
    // Nothing to clean up.
  }
}

/** The document stored under `key`, or undefined when there is none or it does not pass the document check (then it is dropped). */
function readValid(store: SessionStorageLike, key: string): HalfCubeDocument | undefined {
  try {
    const text = store.getItem(key);
    if (text === null) return undefined;
    const doc = withWholeTexts(JSON.parse(text) as HalfCubeDocument);
    if (documentProblems(doc).length === 0) return doc;
  } catch {
    // Damaged text: dropped below.
  }
  removeQuietly(store, key);
  return undefined;
}

/**
 * The stored document, or undefined when there is none or it does not pass the document check (then it is dropped).
 * A document of the older working format is converted and kept under the current key; one that cannot be converted is dropped.
 */
export function loadSessionDocument(store: SessionStorageLike | undefined = storage()): HalfCubeDocument | undefined {
  if (!store) return undefined;
  // A stored document from before the names of shapes gets its numbers (in creation order); one that has them is left alone.
  const current = readValid(store, sessionDocumentKey);
  if (current) return numberNamesInDocument(current);
  const legacy = readValid(store, legacySessionDocumentKey);
  if (!legacy) return undefined;
  removeQuietly(store, legacySessionDocumentKey);
  try {
    const converted = numberNamesInDocument(absoluteLabelsToRelative(legacy));
    if (documentProblems(converted).length > 0) return undefined;
    saveSessionDocument(converted, store);
    return converted;
  } catch {
    return undefined;
  }
}

export function saveSessionDocument(doc: HalfCubeDocument, store: SessionStorageLike | undefined = storage()): void {
  try {
    store?.setItem(sessionDocumentKey, serializeDocument(doc));
  } catch {
    // Storage refused (full, locked down): the document just does not survive a reload.
  }
}

/**
 * The longest a change waits before it is written. Counted from the first change that is not written yet: later changes do not
 * push it back, so a user who never pauses is written just as often.
 */
export const SESSION_WRITE_DELAY_MS = 500;

/** What the keeper needs of the document store (DocumentStore satisfies it as it is). */
export interface SessionDocumentSource {
  snapshotToWrite(): HalfCubeDocument;
  subscribe(listener: () => void): () => void;
  subscribeDirty(listener: () => void): () => void;
  readonly lastChange: ChangeKind;
  readonly isDirty: boolean;
}

/** The page the keeper watches: what is waiting is written when the page is hidden or goes away (reload, close). */
export interface SessionPage {
  addEventListener(type: "pagehide", listener: () => void): void;
  removeEventListener(type: "pagehide", listener: () => void): void;
  readonly document: {
    readonly visibilityState: string;
    addEventListener(type: "visibilitychange", listener: () => void): void;
    removeEventListener(type: "visibilitychange", listener: () => void): void;
  };
}

export interface SessionKeeperOptions {
  store?: SessionStorageLike;
  page?: SessionPage;
  timers?: { setTimeout(callback: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
}

export interface SessionKeeper {
  /** Writes what is waiting, now. Does nothing when the stored document is up to date. */
  flush(): void;
  /** Writes what is waiting and lets go of the document and the page. */
  stop(): void;
}

const keepers = new Set<SessionKeeper>();

/** Writes every waiting change now: before a save or a close, and when the window has crashed. */
export function flushSessionDocument(): void {
  for (const keeper of keepers) keeper.flush();
}

/**
 * Keeps the session storage up to date with the document. A change is written within SESSION_WRITE_DELAY_MS together with the
 * changes made until then. Written at once: a document that replaces another one (new, opened, restored), a document that
 * became clean (saved), and whatever waits when the page is hidden or goes away or flush() is called.
 */
export function keepSessionDocument(source: SessionDocumentSource, options: SessionKeeperOptions = {}): SessionKeeper {
  const store = options.store ?? storage();
  const page = options.page ?? (typeof window === "undefined" ? undefined : window);
  const timers = options.timers ?? {
    setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
    clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
  let waiting = false;
  let timer: unknown;

  const flush = () => {
    if (!waiting) return;
    waiting = false;
    if (timer !== undefined) timers.clearTimeout(timer);
    timer = undefined;
    saveSessionDocument(source.snapshotToWrite(), store);
  };
  const offChange = source.subscribe(() => {
    waiting = true;
    if (source.lastChange === "load") flush();
    else timer ??= timers.setTimeout(flush, SESSION_WRITE_DELAY_MS);
  });
  const offDirty = source.subscribeDirty(() => {
    if (!source.isDirty) flush();
  });
  const onHidden = () => {
    if (page?.document.visibilityState === "hidden") flush();
  };
  page?.addEventListener("pagehide", flush);
  page?.document.addEventListener("visibilitychange", onHidden);

  const keeper: SessionKeeper = {
    flush,
    stop() {
      flush();
      offChange();
      offDirty();
      page?.removeEventListener("pagehide", flush);
      page?.document.removeEventListener("visibilitychange", onHidden);
      keepers.delete(keeper);
    },
  };
  keepers.add(keeper);
  return keeper;
}
