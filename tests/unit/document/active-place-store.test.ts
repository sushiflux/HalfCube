// The place the active component is worked on at, across changes of the document: undo and redo bring it back, a place that goes away gives way to the
// nearest one, and a part that is no longer placed is worked on in the space of the document. It is never stored and never an undo step.
import { describe, expect, it } from "vitest";
import { pathsOf } from "../../../app/src/document/active-place.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";

const store = () => new DocumentStore(occurrenceBase(), { validate: false });
const without = (doc: HalfCubeDocument, ...ids: string[]): HalfCubeDocument => ({ ...doc, occurrences: (doc.occurrences ?? []).filter((o) => !ids.includes(o.id)) });

describe("the place a part is worked on at", () => {
  it("is not an undo step and stays the same across undo and redo of other changes", () => {
    const s = store();
    expect(s.activateComponent("h1", "i4/i2")).toBe(true);
    expect([s.activePlace, s.canUndo]).toEqual(["i4/i2", false]);
    s.commit((doc) => ({ ...doc, components: doc.components.map((c) => (c.id === "h1" ? { ...c, name: "Bügel" } : c)) }));
    s.undo();
    expect(s.activePlace).toBe("i4/i2");
    s.redo();
    expect(s.activePlace).toBe("i4/i2");
  });

  it("gives way to another place of the part when its own goes away, and comes back with the undo", () => {
    const s = store();
    s.activateComponent("h1", "i4/i2");
    let told = 0;
    s.subscribeActive(() => told++);
    s.commit((doc) => without(doc, "i4"));
    expect(pathsOf(s.getSnapshot(), "h1")).toContain(s.activePlace);
    expect([s.activeComponent, s.activePlace === "i4/i2", told]).toEqual(["h1", false, 1]);
    s.undo();
    expect([s.activePlace, told]).toEqual(["i4/i2", 2]);
  });

  it("is the space of the document once the part is placed nowhere, and the start after opening a file", () => {
    const s = store();
    s.activateComponent("h1", "i1");
    s.commit((doc) => without(doc, "i1", "i2", "i3", "i4"));
    expect([s.activeComponent, s.activePlace]).toEqual(["h1", ""]);
    s.load(occurrenceBase());
    expect([s.activeComponent, s.activePlace]).toEqual(["root", ""]);
  });

  it("is never written into the document", () => {
    const s = store();
    s.activateComponent("h1", "i3/i2");
    expect(JSON.stringify(s.getSnapshot())).not.toContain("i3/i2");
  });
});
