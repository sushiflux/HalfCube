// A number that was ever given to a step or a body is never given again, whatever is undone before the document is written: a file that holds this one as a part
// points at it by its numbers. Undo brings back an old state with its old counter, so everything the document is read from again (the file, the backup, the copy for
// a reload) has to be written with the counter the store has reached.
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { DocumentAutosave } from "../../../app/src/files/autosave-host.ts";
import { NoticeStore } from "../../../app/src/files/notices.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { keepSessionDocument, loadSessionDocument } from "../../../app/src/screens/main/autosave.ts";
import { edit, engineError, fakeBridge, newDoc, rig, saved } from "./flow-helpers.ts";

/** A component with the next number, as a change of the user that takes numbers. */
const addPart = (store: DocumentStore): string => {
  const id = store.newId("h");
  store.commit((d) => ({ ...d, components: [...d.components, { id, name: id, bodies: [] }] }));
  return id;
};
/** A change that takes the next name of a dimension too. */
const addNamed = (store: DocumentStore): void => {
  store.newParameterNumber();
  addPart(store);
};

afterEach(() => vi.useRealTimers());

describe("the counters of a written document", () => {
  it("a file saved after an undo gives no number away again", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved(), saved());
    const first = addPart(r.store);
    await r.flow.save();
    r.store.undo();
    await r.flow.save();
    const written = r.engine.pack.mock.calls[1]![0];
    expect(written.components).toHaveLength(1);
    expect(addPart(new DocumentStore(written))).not.toBe(first);
  });

  it("so does the second try without the picture", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved());
    const first = addPart(r.store);
    r.store.undo();
    edit(r.store);
    r.store.undo();
    r.engine.pack.mockRejectedValueOnce(engineError("limit_exceeded", "thumbnail too large"));
    await r.flow.save();
    expect(addPart(new DocumentStore(r.engine.pack.mock.calls[1]![0]))).not.toBe(first);
  });

  it("the document counts as saved, undo back to the saved state too, and nothing else of it changes", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved(), saved());
    addNamed(r.store);
    await r.flow.save();
    r.store.undo();
    expect(r.store.isDirty).toBe(true);
    const shown = r.store.getSnapshot();
    await r.flow.save();
    expect(r.store.isDirty).toBe(false);
    expect(r.store.getSnapshot()).toBe(shown);
    r.store.redo();
    expect(r.store.isDirty).toBe(true);
    r.store.undo();
    expect(r.store.isDirty).toBe(false);
    const written = r.engine.pack.mock.calls[1]![0];
    expect(written).toEqual({ ...shown, nextId: r.store.nextIdValue, nextParameter: r.store.nextParameterValue });
    // Opened again it is written as it is, with the same numbers.
    const again = new DocumentStore(written);
    expect(again.isDirty).toBe(false);
    expect([again.nextIdValue, again.nextParameterValue]).toEqual([r.store.nextIdValue, r.store.nextParameterValue]);
  });

  it("a document whose counters are where the store has them is written as the very same object", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved());
    addPart(r.store);
    await r.flow.save();
    expect(r.engine.pack.mock.calls[0]![0]).toBe(r.store.getSnapshot());
  });

  it("the backup, from which a document is restored, has them too", async () => {
    vi.useFakeTimers();
    const store = new DocumentStore(newDoc());
    const packed: HalfCubeDocument[] = [];
    const t = makeState("de").t;
    const autosave = new DocumentAutosave({
      store,
      recovery: fakeBridge().recovery,
      engine: { pack: async (doc) => (packed.push(doc), new Uint8Array([1])) },
      notices: new NoticeStore(),
      getFile: () => ({ displayName: "Halter.hcube", token: "tok-1" }),
      text: () => ({ t, language: "de" as const }),
    });
    const first = addPart(store);
    store.markSaved();
    store.undo();
    autosave.start("doc-1");
    await vi.advanceTimersByTimeAsync(4000);
    autosave.stop();
    expect(packed).toHaveLength(1);
    expect(addPart(new DocumentStore(packed[0]!))).not.toBe(first);
  });

  it("and so has the copy a reload of the page reads", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    const store = new DocumentStore(newDoc());
    const keeper = keepSessionDocument(store, { store: storage });
    const first = addPart(store);
    store.markSaved();
    store.undo();
    keeper.flush();
    keeper.stop();
    expect(addPart(new DocumentStore(loadSessionDocument(storage)!))).not.toBe(first);
  });
});
