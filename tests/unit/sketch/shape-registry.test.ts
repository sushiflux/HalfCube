// The registry of sketch shapes: every module in model/sketch-shapes is found, the ids are unique, an unknown id is refused
// cleanly, and drawing through addShape makes exactly what addLine, addRectangle and addCircle make.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import type { ShapeModule } from "../../../app/src/model/sketch-shape.ts";
import { buildShapeRegistry, shapeIds, shapeModule } from "../../../app/src/model/sketch-shape-registry.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "../model/solve-link.ts";

const folder = join(import.meta.dirname, "../../../app/src/model/sketch-shapes");
const filesOnDisk = readdirSync(folder)
  .filter((f) => f.endsWith(".ts"))
  .map((f) => f.slice(0, -3))
  .sort();

const stub = (id: string): ShapeModule => ({ id, step: "line", build: () => undefined }) as unknown as ShapeModule;

async function open() {
  const store = new DocumentStore(document({ points: [], lines: [], circles: [], constraints: [] }));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined);
  const sketch = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  return { store, editor, sketch };
}

describe("sketch shape registry", () => {
  it("finds every module of the folder, each under the id of its file", () => {
    expect([...shapeIds].sort()).toEqual(filesOnDisk);
    for (const id of shapeIds) expect(shapeModule(id)?.id).toBe(id);
  });

  it("has the line, rectangle and circle shapes, each recording the step of its own kind", () => {
    for (const id of ["line", "rectangle", "circle"] as const) {
      expect(shapeIds).toContain(id);
      expect(shapeModule(id)?.step).toBe(id);
    }
  });

  it("refuses an id that no module registers", () => {
    expect(shapeModule("nope")).toBeUndefined();
    expect(shapeModule("")).toBeUndefined();
    expect(shapeModule("constructor")).toBeUndefined();
  });

  it("refuses a shape id used twice and sorts by id", () => {
    expect(() => buildShapeRegistry([stub("a"), stub("b"), stub("a")])).toThrow(/"a" is registered twice/);
    expect([...buildShapeRegistry([stub("b"), stub("a")]).keys()]).toEqual(["a", "b"]);
  });

  it("answers an unknown shape as an invalid edit and leaves the sketch alone", async () => {
    const { editor, sketch } = await open();
    const before = sketch();
    const outcome = await editor.addShape("nope" as "line", { a: { x: 0, y: 0 }, b: { x: 1, y: 0 } });
    expect(outcome).toEqual({ ok: false, reason: "invalid", message: 'The sketch has no shape "nope".' });
    expect(sketch()).toBe(before);
  });

  it("makes through addShape exactly what the named editor calls make", async () => {
    const viaNamed = await open();
    await viaNamed.editor.addLine({ x: 0, y: 0 }, { x: 10, y: 0 }, { length: { value: 10, unit: "mm" }, construction: true });
    await viaNamed.editor.addRectangle({ x: 20, y: 0 }, { x: 40, y: 10 });
    await viaNamed.editor.addCircle({ x: 50, y: 5 }, { value: 8, unit: "mm" }, { construction: true });

    const viaShape = await open();
    await viaShape.editor.addShape("line", { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, opts: { length: { value: 10, unit: "mm" }, construction: true } });
    await viaShape.editor.addShape("rectangle", { corner1: { x: 20, y: 0 }, corner2: { x: 40, y: 10 } });
    await viaShape.editor.addShape("circle", { center: { x: 50, y: 5 }, diameter: { value: 8, unit: "mm" }, construction: true });

    expect(viaShape.sketch()).toEqual(viaNamed.sketch());
    expect(viaShape.sketch().steps?.map((s) => s.kind)).toEqual(["line", "rectangle", "circle"]);
  });

  it("keeps the messages of a shape that cannot be made", async () => {
    const { editor, sketch } = await open();
    await editor.addLine({ x: 0, y: 0 }, { x: 5, y: 0 });
    const p = sketch().points[0]!.id;
    expect(await editor.addLine({ snap: p }, { snap: p })).toEqual({ ok: false, reason: "invalid", message: "A line needs two different points.", code: "pointsSame" });
    expect(await editor.addRectangle({ x: 0, y: 0 }, { x: 5, y: 0 })).toEqual({
      ok: false,
      reason: "invalid",
      message: "The two corners of a rectangle must differ in both directions.",
      code: "rectangleFlat",
    });
    expect(await editor.addCircle({ x: 0, y: 0 }, { value: 0, unit: "mm" })).toEqual({
      ok: false,
      reason: "invalid",
      message: "A circle diameter must be a positive length in mm.",
    });
  });
});
