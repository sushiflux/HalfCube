// Formulas through the command interface (what an AI client or a test types): dimension values, parameters and the length of an
// extrusion take a formula over the names of the document; the values that follow move in the same undo step.
import { describe, expect, it } from "vitest";
import type { Dimension, ExtrudeFeature, SketchFeature } from "../../../app/src/document/types.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const sketchOf = (store: ReturnType<typeof setup>["store"], id: string) => store.getSnapshot().timeline.find((f) => f.id === id) as SketchFeature;
const dimsOf = (store: ReturnType<typeof setup>["store"], id: string) => sketchOf(store, id).sketch.constraints.filter((c): c is Dimension => "driving" in c);

describe("sketch.dimension with a formula", () => {
  it("add and set take names, keep the formula and move what follows in one undo step", async () => {
    const { commands, store } = setup();
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
    okResult(await commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "40" })); // d0
    okResult(await commands.run("sketch.circle.add", { center: { x: 100, y: 0 }, diameter: "d0 / 2" })); // d1 = 20
    expect(dimsOf(store, sketch).map((d) => d.value)).toEqual([{ value: 40, unit: "mm" }, { value: 20, unit: "mm", expression: "d0 / 2" }]);

    const before = undoDepth(store);
    const first = dimsOf(store, sketch)[0]!;
    okResult(await commands.run("sketch.dimension.set", { dimension: first.id, value: "60" }));
    expect(dimsOf(store, sketch).map((d) => d.value.value)).toEqual([60, 30]);
    expect(undoDepth(store)).toBe(before + 1);
    okResult(await commands.run("edit.undo"));
    expect(dimsOf(store, sketch).map((d) => d.value.value)).toEqual([40, 20]);
  });

  it("refuses an unknown name and a loop with the reason, and changes nothing", async () => {
    const { commands, store } = setup();
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
    okResult(await commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "40" }));
    okResult(await commands.run("sketch.circle.add", { center: { x: 100, y: 0 }, diameter: "d0 / 2" }));
    const before = store.getSnapshot();
    const d0 = dimsOf(store, sketch)[0]!;
    expect(await commands.run("sketch.circle.add", { center: { x: 200, y: 0 }, diameter: "nothere * 2" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", message: expect.stringContaining("unknownName") },
    });
    expect(await commands.run("sketch.dimension.set", { dimension: d0.id, value: "d1 * 2" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", message: expect.stringContaining("cycle") },
    });
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuses to remove a dimension that a formula uses", async () => {
    const { commands, store } = setup();
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
    okResult(await commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "40" }));
    okResult(await commands.run("sketch.circle.add", { center: { x: 100, y: 0 }, diameter: "d0 / 2" }));
    const d0 = dimsOf(store, sketch)[0]!;
    expect(await commands.run("sketch.remove", { ids: [d0.id] })).toMatchObject({ ok: false, error: { code: "invalid", message: expect.stringContaining("is used by") } });
  });
});

describe("parameters with a formula", () => {
  it("parameter.add and parameter.set take formulas over other parameters", async () => {
    const { commands, store } = setup();
    const a = okResult<{ parameter: { id: string } }>(await commands.run("parameter.add", { name: "Breite", value: "40" }));
    const b = okResult<{ parameter: { value: unknown; expression: string } }>(await commands.run("parameter.add", { name: "Halb", value: "Breite / 2" }));
    expect(b.parameter).toMatchObject({ value: { value: 20, unit: "mm" }, expression: "Breite / 2" });
    okResult(await commands.run("parameter.set", { id: a.parameter.id, value: "100" }));
    expect(store.getSnapshot().parameters.map((p) => p.value.value)).toEqual([100, 50]);
    okResult(await commands.run("edit.undo"));
    expect(store.getSnapshot().parameters.map((p) => p.value.value)).toEqual([40, 20]);
  });

  it("parameter.rename changes the formulas, parameter.remove refuses a used parameter", async () => {
    const { commands, store } = setup();
    const a = okResult<{ parameter: { id: string } }>(await commands.run("parameter.add", { name: "Breite", value: "40" }));
    okResult(await commands.run("parameter.add", { name: "Halb", value: "Breite / 2" }));
    expect(await commands.run("parameter.remove", { id: a.parameter.id })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "in_use" } } });
    okResult(await commands.run("parameter.rename", { id: a.parameter.id, name: "Stärke" }));
    expect(store.getSnapshot().parameters.map((p) => p.expression)).toEqual(["40 mm", "Stärke / 2"]);
    okResult(await commands.run("edit.undo"));
    expect(store.getSnapshot().parameters.map((p) => p.expression)).toEqual(["40 mm", "Breite / 2"]);
  });

  it("names the formula error of a value", async () => {
    const { commands } = setup();
    expect(await commands.run("parameter.add", { name: "A", value: "B * 2" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "value", code: "expression", message: expect.stringContaining("unknownName at 0") }] } },
    });
  });
});

describe("the length of an extrusion with a formula", () => {
  it("is kept with its formula and follows the dimension it uses, in the same undo step", async () => {
    const { commands, store } = setup();
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
    okResult(await commands.run("sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 20 } }));
    const first = sketchOf(store, sketch).sketch.lines[0]!;
    okResult(await commands.run("sketch.dimension.add", { kind: "distance", refs: [first.id], value: "40" })); // d0
    okResult(await commands.run("sketch.finish"));
    const { feature } = okResult<{ feature: string }>(await commands.run("extrude.create", { sketch, distance: "d0 / 4" }));
    const step = () => store.getSnapshot().timeline.find((f) => f.id === feature) as ExtrudeFeature;
    expect(step().distance).toEqual({ value: 10, unit: "mm", expression: "d0 / 4" });

    okResult(await commands.run("sketch.edit", { sketch }));
    const d0 = dimsOf(store, sketch)[0]!;
    const before = undoDepth(store);
    okResult(await commands.run("sketch.dimension.set", { dimension: d0.id, value: "80" }));
    expect(step().distance).toEqual({ value: 20, unit: "mm", expression: "d0 / 4" });
    expect(undoDepth(store)).toBe(before + 1);
    okResult(await commands.run("sketch.finish"));
    okResult(await commands.run("edit.undo"));
    expect(step().distance.value).toBe(10);
  });

  it("extrude.edit takes a formula too, and a loop-free unknown name is refused", async () => {
    const { commands, store } = setup();
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
    okResult(await commands.run("sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 20 } }));
    okResult(await commands.run("sketch.finish"));
    const dicke = okResult<{ parameter: { id: string } }>(await commands.run("parameter.add", { name: "Dicke", value: "6" }));
    const { feature } = okResult<{ feature: string }>(await commands.run("extrude.create", { sketch, distance: "Dicke * 2" }));
    expect((store.getSnapshot().timeline.find((f) => f.id === feature) as ExtrudeFeature).distance).toEqual({ value: 12, unit: "mm", expression: "Dicke * 2" });
    okResult(await commands.run("parameter.set", { id: dicke.parameter.id, value: "10" }));
    expect((store.getSnapshot().timeline.find((f) => f.id === feature) as ExtrudeFeature).distance.value).toBe(20);
    expect(await commands.run("extrude.edit", { feature, distance: "Breite" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});
