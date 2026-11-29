// Saved state of the store: isDirty follows snapshot identity, so undo and redo back to the saved state clean/dirty it.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";

const empty = (id = "d") => createEmptyDocument({ rootName: "Teil", documentId: id });
const rename = (name: string) => (d: HalfCubeDocument): HalfCubeDocument => ({ ...d, components: [{ ...d.components[0]!, name }] });

describe("DocumentStore saved state", () => {
  it("starts clean, becomes dirty on a commit and clean again on markSaved", () => {
    const store = new DocumentStore(empty());
    expect(store.isDirty).toBe(false);
    store.commit(rename("A"));
    expect(store.isDirty).toBe(true);
    store.markSaved();
    expect(store.isDirty).toBe(false);
    store.commit(rename("B"));
    expect(store.isDirty).toBe(true);
  });

  it("is clean again when undo returns to the saved snapshot and dirty again on redo", () => {
    const store = new DocumentStore(empty());
    store.commit(rename("A"));
    store.markSaved();
    store.commit(rename("B"));
    expect(store.isDirty).toBe(true);
    store.undo();
    expect(store.isDirty).toBe(false);
    store.redo();
    expect(store.isDirty).toBe(true);
    store.undo();
    store.undo();
    expect(store.isDirty).toBe(true); // the initial state is not the saved one
    store.redo();
    expect(store.isDirty).toBe(false);
  });

  it("returns to the initial state clean when nothing was saved", () => {
    const store = new DocumentStore(empty());
    store.commit(rename("A"));
    store.undo();
    expect(store.isDirty).toBe(false);
  });

  it("does not become clean by an equal-looking but different document", () => {
    const store = new DocumentStore(empty());
    store.commit(rename("A"));
    store.markSaved();
    store.commit(rename("B"));
    store.commit(rename("A")); // same content as the saved state, another snapshot
    expect(store.isDirty).toBe(true);
  });

  it("stays clean on a no-op commit", () => {
    const store = new DocumentStore(empty());
    store.commit((d) => d);
    expect(store.isDirty).toBe(false);
  });

  it("counts a load as saved and drops the old history", () => {
    const store = new DocumentStore(empty());
    store.commit(rename("A"));
    expect(store.isDirty).toBe(true);
    store.load(empty("other"));
    expect(store.isDirty).toBe(false);
    expect(store.canUndo).toBe(false);
    store.commit(rename("B"));
    expect(store.isDirty).toBe(true);
    store.undo();
    expect(store.isDirty).toBe(false);
  });

  it("keeps the document dirty when it changed while an asynchronous save was running", () => {
    const store = new DocumentStore(empty());
    store.commit(rename("A"));
    const written = store.getSnapshot(); // taken when the save started
    store.commit(rename("B")); // edited while the file was being written
    store.markSaved(written);
    expect(store.isDirty).toBe(true);
    store.undo();
    expect(store.isDirty).toBe(false);
  });

  it("stays dirty after a save whose snapshot can no longer be reached", () => {
    const store = new DocumentStore(empty(), { maxUndo: 1 });
    store.commit(rename("A"));
    store.markSaved();
    store.commit(rename("B"));
    store.commit(rename("C")); // the saved state fell out of the undo depth
    store.undo();
    expect(store.isDirty).toBe(true);
  });

  it("handles undo groups: one undo returns to the saved state", () => {
    const store = new DocumentStore(empty());
    store.markSaved();
    store.group(() => {
      store.commit(rename("A"));
      store.commit(rename("B"));
    });
    expect(store.isDirty).toBe(true);
    store.undo();
    expect(store.isDirty).toBe(false);
  });

  it("does not notify the normal listeners for a save", () => {
    const store = new DocumentStore(empty());
    let calls = 0;
    store.subscribe(() => calls++);
    store.commit(rename("A"));
    store.markSaved();
    expect(calls).toBe(1);
    expect(store.changeCount).toBe(1);
  });

  it("notifies the dirty listeners only when the dirty state flips", () => {
    const store = new DocumentStore(empty());
    const seen: boolean[] = [];
    const off = store.subscribeDirty(() => seen.push(store.isDirty));
    store.commit(rename("A")); // clean -> dirty
    store.commit(rename("B")); // still dirty
    store.markSaved(); // -> clean
    store.markSaved(); // still clean
    store.commit(rename("C")); // -> dirty
    store.undo(); // -> clean
    store.redo(); // -> dirty
    store.load(empty("x")); // -> clean
    store.load(empty("y")); // still clean
    expect(seen).toEqual([true, false, true, false, true, false]);
    off();
    store.commit(rename("D"));
    expect(seen).toHaveLength(6);
  });
});
