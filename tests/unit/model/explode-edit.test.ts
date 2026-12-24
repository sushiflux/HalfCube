// The offsets of the exploded view as undo steps, and the commands for them: one step per drag, everything back in one, refusals, and nothing of it is a new model.
import { describe, expect, it } from "vitest";
import { MAX_MODEL_EXTENT_MM } from "../../../app/src/document/model-limits.ts";
import { explodeHandOffsets } from "../../../app/src/document/explode-offsets.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { resetExplodeOffsets, setExplodeOffsets } from "../../../app/src/model/explode-edit.ts";
import { modelKey } from "../../../app/src/model/model-sync.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const offset = { x: 5, y: 0, z: -2.5 };

describe("offsets of the exploded view", () => {
  it("are one undo step each, need the newer format only while there are any, and are no new model", () => {
    const base = occurrenceBase();
    const store = new DocumentStore(base);
    expect(setExplodeOffsets(store, { occurrences: new Map([["i1", offset]]), bodies: new Map([["b5", offset]]) })).toEqual({ ok: true, changed: true });
    const doc = store.getSnapshot();
    expect(documentProblems(doc)).toEqual([]);
    expect([doc.format, explodeHandOffsets(doc), undoDepth(store)]).toEqual([7, 2, 1]);
    expect(modelKey(doc)).toBe(modelKey(base));
    // The same again is no step, zero and null take an offset away.
    expect(setExplodeOffsets(store, { occurrences: new Map([["i1", offset]]) })).toEqual({ ok: true, changed: false });
    setExplodeOffsets(store, { occurrences: new Map([["i1", null]]), bodies: new Map([["b5", { x: 0, y: 0, z: 0 }]]) });
    expect(store.getSnapshot()).toEqual(base);
    store.undo();
    store.undo();
    expect(store.getSnapshot()).toEqual(base);
  });

  it("all go with one reset, which one undo takes back", () => {
    const store = new DocumentStore(occurrenceBase());
    expect(resetExplodeOffsets(store)).toEqual({ changed: false });
    setExplodeOffsets(store, { occurrences: new Map([["i1", offset]]) });
    setExplodeOffsets(store, { bodies: new Map([["b5", offset]]) });
    const dragged = store.getSnapshot();
    expect(resetExplodeOffsets(store)).toEqual({ changed: true });
    expect(store.getSnapshot()).toEqual(occurrenceBase());
    store.undo();
    expect(store.getSnapshot()).toEqual(dragged);
  });

  it("are refused for a held part, for what is not there and beyond the limits, and nothing changes", () => {
    const store = new DocumentStore(occurrenceBase());
    expect(setExplodeOffsets(store, { occurrences: new Map([["i2", offset]]) })).toMatchObject({ ok: false, refusal: { reason: "fixed", id: "i2" } });
    expect(setExplodeOffsets(store, { occurrences: new Map([["i9", offset]]) })).toMatchObject({ ok: false, refusal: { reason: "not_found", kind: "occurrence" } });
    expect(setExplodeOffsets(store, { bodies: new Map([["b9", offset]]) })).toMatchObject({ ok: false, refusal: { reason: "not_found", kind: "body" } });
    expect(setExplodeOffsets(store, { bodies: new Map([["b5", { x: MAX_MODEL_EXTENT_MM * 2, y: 0, z: 0 }]]) })).toMatchObject({ ok: false, refusal: { reason: "too_far" } });
    expect(undoDepth(store)).toBe(0);
  });
});

describe("the commands", () => {
  it("set and reset the offsets", async () => {
    const { commands, store } = setup();
    store.load(occurrenceBase());
    expect(okResult(await commands.run("explode.setOffsets", { occurrences: [{ occurrence: "i1", offset }], bodies: [{ body: "b5", offset }] }))).toEqual({ changed: true, offsets: 2 });
    expect(await commands.run("explode.setOffsets", { occurrences: [{ occurrence: "i2", offset }] })).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(await commands.run("explode.setOffsets", { bodies: [{ body: "b9", offset }] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(okResult(await commands.run("explode.reset", {}))).toEqual({ changed: true });
    expect(okResult(await commands.run("explode.reset", {}))).toEqual({ changed: false });
  });
});
