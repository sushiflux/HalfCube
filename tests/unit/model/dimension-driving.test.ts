// Switching an existing dimension between driving and reference ("nur anzeigend") in the sketch editor, the side of the card "Als Referenzmaß" /
// "Als treibendes Maß" (screens/sketch/DimensionModeCard.tsx): ONE undo step, the number and name of the dimension stay, the value stays (a reference
// dimension that becomes a driving one takes the value it measured, so nothing moves), a refusal of the engine leaves the sketch alone, and a switch to
// the state it is in changes nothing.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink, type SolveLinkOptions } from "./solve-link.ts";

const mm = (value: number) => ({ value, unit: "mm" as const });
const label = { x: 0, y: 0 };

async function open(options: SolveLinkOptions = {}) {
  const store = new DocumentStore(document({ points: [], lines: [], circles: [], constraints: [] }));
  const editor = await SketchEditorImpl.open({ link: solveLink(options), store }, "f1", () => undefined);
  await editor.addLine({ x: 0, y: 0 }, { x: 40, y: 0 });
  const line = sketchFeature(store.getSnapshot(), "f1")!.sketch.lines[0]!.id;
  return { store, editor, line };
}
const sketchOf = (store: DocumentStore): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
const dimOf = (store: DocumentStore, id: string): Dimension => sketchOf(store).constraints.find((c): c is Dimension => c.id === id && "driving" in c)!;

function undoDepth(store: DocumentStore): number {
  let n = 0;
  while (store.undo()) n += 1;
  for (let i = 0; i < n; i++) store.redo();
  return n;
}

describe("a driving dimension becomes a reference dimension and back", () => {
  it("keeps its id, number and place; the shown value is the measured one; one undo step each way", async () => {
    const { store, editor, line } = await open();
    expect(await editor.addDimension("distance", [line], mm(40), label)).toEqual({ ok: true });
    const id = sketchOf(store).constraints.at(-1)!.id;
    const before = dimOf(store, id);
    const depth = undoDepth(store);

    expect(await editor.setDriving(id, false)).toEqual({ ok: true });
    const reference = dimOf(store, id);
    expect(reference).toMatchObject({ id, kind: "distance", refs: [line], driving: false, number: before.number, label: before.label, value: mm(40) });
    expect(undoDepth(store)).toBe(depth + 1);

    // Back: the reference dimension takes what it measures (the fake link measures the line, 40 mm), so nothing moves.
    const geometry = sketchOf(store).points;
    expect(await editor.setDriving(id, true)).toEqual({ ok: true });
    expect(dimOf(store, id)).toMatchObject({ id, driving: true, number: before.number, label: before.label });
    expect(dimOf(store, id).value.value).toBeCloseTo(40, 9);
    expect(sketchOf(store).points).toEqual(geometry);
    expect(undoDepth(store)).toBe(depth + 2);

    // One undo takes back one switch.
    expect(store.undo()).toBe(true);
    expect(dimOf(store, id).driving).toBe(false);
    expect(store.undo()).toBe(true);
    expect(dimOf(store, id).driving).toBe(true);
  });

  it("a switch to the state the dimension is in changes nothing, not even an undo step", async () => {
    const { store, editor, line } = await open();
    await editor.addDimension("distance", [line], mm(40), label);
    const id = sketchOf(store).constraints.at(-1)!.id;
    const before = store.getSnapshot();
    const depth = undoDepth(store);
    expect(await editor.setDriving(id, true)).toEqual({ ok: true });
    expect(store.getSnapshot()).toBe(before);
    expect(undoDepth(store)).toBe(depth);
  });

  it("a switch to a driving dimension that the engine refuses (it repeats or contradicts what is there) changes nothing and says why", async () => {
    // The engine of this test refuses every sketch with a second driving dimension on the same line.
    const twice = (s: SketchData) => (s.constraints.filter((c) => "driving" in c && c.driving).length > 1 ? ("redundant" as const) : null);
    const { store, editor, line } = await open({ refuse: twice });
    await editor.addDimension("distance", [line], mm(40), label);
    const first = sketchOf(store).constraints.at(-1)!.id;
    expect(await editor.addDimension("distance", [line], mm(40), label)).toMatchObject({ ok: false, reason: "rejected" });
    // The same dimension as a reference dimension, the way the contradiction dialog makes it.
    expect(await editor.addDimension("distance", [line], null, label, { driving: false })).toEqual({ ok: true });
    const second = sketchOf(store).constraints.at(-1)!.id;
    expect(second).not.toBe(first);
    const before = store.getSnapshot();
    expect(await editor.setDriving(second, true)).toMatchObject({ ok: false, reason: "rejected", redundant: ["d3"] });
    expect(store.getSnapshot()).toBe(before);
    expect(dimOf(store, second).driving).toBe(false);
  });

  it("an unknown dimension is refused (the offset dimension, which always drives, is refused in sketch-modify-editor.test.ts)", async () => {
    const { editor } = await open();
    expect(await editor.setDriving("d99", false)).toMatchObject({ ok: false, reason: "invalid", code: "noSuchDimension" });
  });
});
