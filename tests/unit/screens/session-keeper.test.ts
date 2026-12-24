// The session copy of the document is written a moment after a change, together with the changes made until then (screens/main/autosave.ts).
// These tests hold what may not get lost by waiting: the longest delay, also while the user never pauses, and every case that writes at once.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyDocument, DocumentStore, type HalfCubeDocument } from "../../../app/src/document/index.ts";
import type { EngineSession } from "../../../app/src/engine/index.ts";
import { flushSessionDocument, keepSessionDocument, loadSessionDocument, SESSION_WRITE_DELAY_MS, sessionDocumentKey, type SessionKeeper, type SessionPage, type SessionStorageLike } from "../../../app/src/screens/main/autosave.ts";
import { getMainModel } from "../../../app/src/screens/main/main-model.ts";

function memoryStorage(): SessionStorageLike & { writes: number } {
  const data = new Map<string, string>();
  return {
    writes: 0,
    getItem: (k) => data.get(k) ?? null,
    setItem(k, v) {
      this.writes++;
      data.set(k, v);
    },
    removeItem: (k) => void data.delete(k),
  };
}

function fakePage() {
  const listeners = { pagehide: new Set<() => void>(), visibilitychange: new Set<() => void>() };
  const page: SessionPage & { document: { visibilityState: string } } = {
    addEventListener: (type, l) => void listeners[type].add(l),
    removeEventListener: (type, l) => void listeners[type].delete(l),
    document: {
      visibilityState: "visible",
      addEventListener: (type: "visibilitychange", l: () => void) => void listeners[type].add(l),
      removeEventListener: (type: "visibilitychange", l: () => void) => void listeners[type].delete(l),
    },
  };
  return { page, fire: (type: keyof typeof listeners) => [...listeners[type]].forEach((l) => l()), count: () => listeners.pagehide.size + listeners.visibilitychange.size };
}

const empty = (name = "Teil") => createEmptyDocument({ rootName: name, documentId: "11111111-1111-4111-8111-111111111111" });
const renamed = (name: string) => (doc: HalfCubeDocument): HalfCubeDocument => ({ ...doc, components: doc.components.map((c) => ({ ...c, name })) });

let store: DocumentStore;
let storage: ReturnType<typeof memoryStorage>;
let page: ReturnType<typeof fakePage>;
let keeper: SessionKeeper;

/** The name of the root component in the stored copy, or undefined while nothing is stored. */
const stored = () => loadSessionDocument(storage)?.components[0]?.name;

beforeEach(() => {
  vi.useFakeTimers();
  store = new DocumentStore(empty());
  storage = memoryStorage();
  page = fakePage();
  keeper = keepSessionDocument(store, { store: storage, page: page.page });
});
afterEach(() => {
  keeper.stop();
  vi.useRealTimers();
});

describe("the delayed session copy", () => {
  it("does not write inside the change, and within a second afterwards", () => {
    expect(SESSION_WRITE_DELAY_MS).toBeLessThanOrEqual(1000);
    store.commit(renamed("A"));
    expect(storage.writes).toBe(0);
    vi.advanceTimersByTime(SESSION_WRITE_DELAY_MS);
    expect(stored()).toBe("A");
    expect(storage.writes).toBe(1);
  });

  it("writes changes made in a row once", () => {
    for (const name of ["A", "B", "C"]) store.commit(renamed(name));
    vi.advanceTimersByTime(SESSION_WRITE_DELAY_MS);
    expect(storage.writes).toBe(1);
    expect(stored()).toBe("C");
  });

  it("is never further behind than the delay, also while the user never pauses", () => {
    const step = 100;
    const at: number[] = [];
    // How long the oldest change that is not in the copy has been waiting, after every change.
    const waited: number[] = [];
    for (let i = 0; i < 50; i++) {
      store.commit(renamed(`n${i}`));
      at.push(Date.now());
      vi.advanceTimersByTime(step);
      const have = stored();
      const first = have === undefined ? 0 : Number(have.slice(1)) + 1;
      waited.push(first <= i ? Date.now() - at[first]! : 0);
    }
    expect(Math.max(...waited)).toBeLessThan(SESSION_WRITE_DELAY_MS);
    expect(storage.writes).toBeGreaterThanOrEqual(Math.floor((50 * step) / SESSION_WRITE_DELAY_MS) - 1);
    expect(storage.writes).toBeLessThanOrEqual(Math.ceil((50 * step) / SESSION_WRITE_DELAY_MS));
  });

  it("writes undo and redo like any change", () => {
    store.commit(renamed("A"));
    vi.advanceTimersByTime(SESSION_WRITE_DELAY_MS);
    store.undo();
    vi.advanceTimersByTime(SESSION_WRITE_DELAY_MS);
    expect(stored()).toBe("Teil");
    store.redo();
    vi.advanceTimersByTime(SESSION_WRITE_DELAY_MS);
    expect(stored()).toBe("A");
  });

  it.each([
    ["the page goes away (reload, close)", () => page.fire("pagehide")],
    [
      "the page is hidden",
      () => {
        page.page.document.visibilityState = "hidden";
        page.fire("visibilitychange");
      },
    ],
    ["flush is asked for (crash page, save, close question)", () => flushSessionDocument()],
    ["the document was saved", () => store.markSaved()],
  ])("writes at once when %s", (_name, happens) => {
    store.commit(renamed("A"));
    expect(storage.writes).toBe(0);
    happens();
    expect(stored()).toBe("A");
    // The waiting write is done with: the timer does not write a second time.
    vi.advanceTimersByTime(SESSION_WRITE_DELAY_MS * 2);
    expect(storage.writes).toBe(1);
  });

  it("does not write when the page becomes visible again", () => {
    store.commit(renamed("A"));
    page.fire("visibilitychange");
    expect(storage.writes).toBe(0);
  });

  it("writes a document that replaces another one at once (new, opened, restored)", () => {
    store.commit(renamed("A"));
    store.load(empty("Opened"));
    expect(stored()).toBe("Opened");
    vi.advanceTimersByTime(SESSION_WRITE_DELAY_MS);
    expect(stored()).toBe("Opened");
    expect(storage.writes).toBe(1);
  });

  it("writes nothing when nothing is waiting, so a reload keeps what the storage holds", () => {
    storage.setItem(sessionDocumentKey, "from elsewhere");
    page.fire("pagehide");
    flushSessionDocument();
    expect(storage.getItem(sessionDocumentKey)).toBe("from elsewhere");
  });

  it("writes what waits when it is stopped, and nothing afterwards", () => {
    store.commit(renamed("A"));
    keeper.stop();
    expect(stored()).toBe("A");
    expect(page.count()).toBe(0);
    store.commit(renamed("B"));
    vi.advanceTimersByTime(SESSION_WRITE_DELAY_MS);
    flushSessionDocument();
    expect(stored()).toBe("A");
  });

  it("survives a storage that refuses to write", () => {
    storage.setItem = () => {
      throw new Error("quota");
    };
    store.commit(renamed("A"));
    expect(() => vi.advanceTimersByTime(SESSION_WRITE_DELAY_MS)).not.toThrow();
  });
});

describe("the model of the page", () => {
  it("writes what the old model has waiting before the model of another engine session reads the copy", () => {
    const kept = memoryStorage();
    vi.stubGlobal("sessionStorage", kept);
    try {
      const first = getMainModel(null);
      first.document.commit(renamed("Waiting"));
      expect(kept.writes).toBe(0);
      const session = { getStatus: () => ({ phase: "starting" }), subscribe: () => () => undefined, client: {} } as unknown as EngineSession;
      const second = getMainModel(session);
      expect(second).not.toBe(first);
      expect(second.document.getSnapshot().components[0]?.name).toBe("Waiting");
      second.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
