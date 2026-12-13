// The editor's side of dragging a dimension (SketchEditor.previewLabel and moveLabel): while the number is dragged the view shows it at the pointer
// and nothing else changes (no engine request, no document change, no undo step); cancelPreview shows the committed place again; the release is ONE
// undo step in which the stored label (relative to the measured geometry) and the value of the dimension are what they should be. The tool's side is
// tests/unit/sketch/dimension-drag.test.ts.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

const mm = (value: number) => ({ value, unit: "mm" as const });

async function open() {
  const store = new DocumentStore(document({ points: [], lines: [], circles: [], constraints: [] }));
  const base = solveLink();
  const requests: string[] = [];
  const link: EngineLink = { ...base, request: ((command: { type: string }, ...rest: unknown[]) => (requests.push(command.type), (base.request as (...a: unknown[]) => unknown)(command, ...rest))) as EngineLink["request"] };
  const editor = await SketchEditorImpl.open({ link, store }, "f1", () => undefined);
  await editor.addLine({ x: 0, y: 0 }, { x: 40, y: 0 });
  const line = sketchFeature(store.getSnapshot(), "f1")!.sketch.lines[0]!.id;
  await editor.addDimension("distance", [line], mm(40), { x: 20, y: 6 });
  const id = editor.getView().dimensions[0]!.id;
  requests.length = 0;
  return { store, editor, id, requests };
}
const sketchOf = (store: DocumentStore): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
const dimOf = (store: DocumentStore, id: string): Dimension => sketchOf(store).constraints.find((c): c is Dimension => c.id === id && "driving" in c)!;
const labelIn = (editor: { getView(): { dimensions: { id: string; label: { x: number; y: number } }[] } }, id: string) => editor.getView().dimensions.find((d) => d.id === id)!.label;

describe("previewLabel", () => {
  it("shows the number at the point and touches nothing else: no request, no change of the document, no undo step", async () => {
    const { store, editor, id, requests } = await open();
    const before = store.getSnapshot();
    let told = 0;
    editor.subscribe(() => (told += 1));
    editor.previewLabel(id, { x: 31, y: -9 });
    expect(labelIn(editor, id)).toEqual({ x: 31, y: -9 });
    expect(told).toBe(1);
    expect(requests).toEqual([]);
    expect(store.getSnapshot()).toBe(before);
    expect(editor.getView().dimensions[0]!.value).toEqual(mm(40));
  });

  it("cancelPreview shows the committed place again", async () => {
    const { editor, id } = await open();
    const placed = { ...labelIn(editor, id) };
    editor.previewLabel(id, { x: 31, y: -9 });
    editor.previewLabel(id, { x: 12, y: 14 });
    expect(labelIn(editor, id)).toEqual({ x: 12, y: 14 });
    editor.cancelPreview();
    expect(labelIn(editor, id)).toEqual(placed);
  });

  it("an unknown dimension changes nothing", async () => {
    const { editor } = await open();
    const view = editor.getView();
    editor.previewLabel("d99", { x: 1, y: 1 });
    expect(editor.getView()).toBe(view);
  });
});

describe("moveLabel after a drag", () => {
  it("is one undo step, stores the place relative to the line, leaves the value alone and asks the engine for nothing", async () => {
    const { store, editor, id, requests } = await open();
    const before = dimOf(store, id);
    editor.previewLabel(id, { x: 10, y: -8 });
    editor.previewLabel(id, { x: 30, y: -12 });
    expect(await editor.moveLabel(id, { x: 30, y: -12 })).toEqual({ ok: true });
    expect(requests).toEqual([]);
    expect(labelIn(editor, id)).toEqual({ x: 30, y: -12 });
    const after = dimOf(store, id);
    expect(after.value).toEqual(before.value);
    expect(after.label.x).toBeCloseTo((30 - 20) / 40, 9);
    expect(after.label.y).toBeCloseTo(-12, 9);
    // One undo takes the whole drag back.
    expect(store.undo()).toBe(true);
    expect(dimOf(store, id).label).toEqual(before.label);
  });
});
