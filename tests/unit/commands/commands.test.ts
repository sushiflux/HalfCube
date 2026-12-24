// The built-in commands, each with a happy path and at least one failure, run through the real model layer against a
// stand-in engine (helpers.ts).
import { describe, expect, it } from "vitest";
import type { FileService } from "../../../app/src/commands/index.ts";
import type { CommandRegistry } from "../../../app/src/commands/registry.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
import type { ExtrudeFeature, SketchFeature } from "../../../app/src/document/types.ts";
import { EngineRefusedError } from "../../../app/src/engine/errors.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

type Added = { added: { points: string[]; lines: string[]; circles: string[]; constraints: string[] } };

const sketchOf = (s: { store: DocumentStore }, id: string) => s.store.getSnapshot().timeline.find((f) => f.id === id) as SketchFeature;

async function withSketch(options: Parameters<typeof setup>[0] = {}) {
  const s = setup(options);
  const { sketch } = okResult<{ sketch: string }>(await s.commands.run("sketch.create", { plane: "xy" }));
  return { ...s, sketch };
}

/** A finished sketch with one rectangle (one closed area). */
async function withRectangle(commands: CommandRegistry) {
  const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
  okResult(await commands.run("sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 20 } }));
  okResult(await commands.run("sketch.finish"));
  return sketch;
}

describe("edit.undo and edit.redo", () => {
  it("undo and redo the last command", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("parameter.add", { name: "Breite", value: "10" }));
    okResult(await commands.run("edit.undo"));
    expect(store.getSnapshot().parameters).toEqual([]);
    okResult(await commands.run("edit.redo"));
    expect(store.getSnapshot().parameters.map((p) => p.name)).toEqual(["Breite"]);
  });

  it("are unavailable when there is nothing to undo or redo", async () => {
    const { commands } = setup();
    expect(await commands.run("edit.undo")).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "nothing_to_undo" } } });
    expect(await commands.run("edit.redo")).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "nothing_to_redo" } } });
  });

  it("inside a sketch undo reaches back only to when the sketch was opened", async () => {
    const { commands, store, sketch } = await withSketch();
    okResult(await commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
    okResult(await commands.run("edit.undo"));
    expect(sketchOf({ store }, sketch).sketch.lines).toEqual([]);
    expect(await commands.run("edit.undo")).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "sketch_start" } } });
    expect(store.getSnapshot().timeline.map((f) => f.id)).toEqual([sketch]);
    okResult(await commands.run("edit.redo"));
    expect(sketchOf({ store }, sketch).sketch.lines).toHaveLength(1);
  });
});

describe("document.setUnits", () => {
  it("changes the unit, and later lengths without a unit are read in it", async () => {
    const s = await withSketch();
    expect(okResult(await s.commands.run("document.setUnits", { lengthUnit: "cm", lengthDecimals: 2 }))).toMatchObject({
      settings: { lengthUnit: "cm", lengthDecimals: 2 },
    });
    okResult(await s.commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "2" }));
    const circle = sketchOf(s, s.sketch).sketch.circles[0]!;
    expect(circle.radius).toBe(10);
  });

  it("refuses an empty change and a value out of range", async () => {
    const { commands, store } = setup();
    expect(await commands.run("document.setUnits", {})).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("document.setUnits", { lengthDecimals: 9 })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("document.setUnits", { lengthUnit: "yd" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.canUndo).toBe(false);
  });
});

describe("parameters", () => {
  it("parameter.add reads the value with the document unit and keeps the typed text", async () => {
    const { commands } = setup();
    const { parameter } = okResult<{ parameter: { id: string; value: unknown; expression: string } }>(await commands.run("parameter.add", { name: "Breite", value: "4 cm" }));
    expect(parameter).toMatchObject({ value: { value: 40, unit: "mm" }, expression: "4 cm" });
    const angle = okResult<{ parameter: { value: unknown } }>(await commands.run("parameter.add", { name: "Winkel", value: { value: 30, unit: "deg" } }));
    expect(angle.parameter.value).toEqual({ value: 30, unit: "deg" });
  });

  it("parameter.add refuses a taken or reserved name with the name's error code", async () => {
    const { commands } = setup();
    okResult(await commands.run("parameter.add", { name: "Breite", value: "10" }));
    expect(await commands.run("parameter.add", { name: "breite", value: "5" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "name", code: "duplicate" }] } },
    });
    expect(await commands.run("parameter.add", { name: "d3", value: "5" })).toMatchObject({ ok: false, error: { details: { issues: [{ code: "reservedDimension" }] } } });
  });

  it("parameter.rename, parameter.set and parameter.remove", async () => {
    const { commands, store } = setup();
    const { parameter } = okResult<{ parameter: { id: string } }>(await commands.run("parameter.add", { name: "Breite", value: "10" }));
    okResult(await commands.run("parameter.rename", { id: parameter.id, name: "Länge" }));
    okResult(await commands.run("parameter.set", { id: parameter.id, value: "2 in" }));
    expect(store.getSnapshot().parameters[0]).toMatchObject({ name: "Länge", value: { value: 50.8, unit: "mm" }, expression: "2 in" });
    okResult(await commands.run("parameter.remove", { id: parameter.id }));
    expect(store.getSnapshot().parameters).toEqual([]);
    expect(undoDepth(store)).toBe(4);
  });

  it("rename, set and remove answer not_found for an unknown id, invalid_params for a bad value, unavailable without parameters", async () => {
    const { commands } = setup();
    expect(await commands.run("parameter.remove", { id: "q1" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_parameters" } } });
    const { parameter } = okResult<{ parameter: { id: string } }>(await commands.run("parameter.add", { name: "Breite", value: "10" }));
    expect(await commands.run("parameter.rename", { id: "q999", name: "X" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "q999" } } });
    expect(await commands.run("parameter.set", { id: parameter.id, value: "30°" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "value", code: "wrongUnit" }] } },
    });
    expect(await commands.run("parameter.remove", { id: "q999" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("sketch.create, sketch.edit and sketch.finish", () => {
  it("create opens a new sketch as one undo step; finish closes it", async () => {
    const { commands, store } = setup();
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xz" }));
    expect(commands.workspace.getState()).toMatchObject({ sketch });
    expect(store.getSnapshot().timeline[0]).toMatchObject({ id: sketch, type: "sketch", plane: { plane: "xz" } });
    expect(okResult(await commands.run("sketch.finish"))).toEqual({ sketch });
    expect(commands.workspace.getState().sketch).toBeNull();
    expect(undoDepth(store)).toBe(1);
  });

  it("create is unavailable while a sketch is open, finish while none is", async () => {
    const { commands } = await withSketch();
    expect(await commands.run("sketch.create", { plane: "xy" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "sketch_open" } } });
    okResult(await commands.run("sketch.finish"));
    expect(await commands.run("sketch.finish")).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_open_sketch" } } });
  });

  it("create answers engine when the engine cannot open the sketch; the step stays and sketch.edit can open it", async () => {
    const { commands, store } = setup({ crash: new Set(["sketch.solve"]) });
    const r = await commands.run("sketch.create", { plane: "xy" });
    expect(r).toMatchObject({ ok: false, error: { code: "engine" } });
    expect(commands.workspace.sketch).toBeNull();
    const id = store.getSnapshot().timeline[0]!.id;
    expect(await commands.run("sketch.edit", { sketch: id })).toMatchObject({ ok: false, error: { code: "engine" } });
  });

  it("sketch.edit names a refusal of the engine client (the sketch stopped the engine twice) in the details, a plain crash not", async () => {
    const ok = setup();
    const sketch = await withRectangle(ok.commands);
    const refusal = new EngineRefusedError({
      fingerprint: "0123456789abcdef",
      type: "sketch.solve",
      strikes: 2,
      causes: [
        { kind: "hang", userCancelled: false, message: "first" },
        { kind: "hang", userCancelled: false, message: "second" },
      ],
    });
    const refused = setup({ fail: new Map([["sketch.solve", refusal]]) });
    refused.store.commit(ok.store.getSnapshot());
    const answer = await refused.commands.run("sketch.edit", { sketch });
    expect(answer).toMatchObject({ ok: false, error: { code: "engine", details: { refused: true } } });
    expect(!answer.ok && answer.error.message).toContain("0123456789abcdef");
    const crashed = setup({ crash: new Set(["sketch.solve"]) });
    crashed.store.commit(ok.store.getSnapshot());
    const plain = await crashed.commands.run("sketch.edit", { sketch });
    expect(plain).toMatchObject({ ok: false, error: { code: "engine" } });
    expect(!plain.ok && plain.error.details?.refused).toBeUndefined();
  });

  it("sketch.edit opens an existing sketch, not_found for an unknown one", async () => {
    const { commands } = setup();
    const sketch = await withRectangle(commands);
    expect(await commands.run("sketch.edit", { sketch: "f999" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(okResult(await commands.run("sketch.edit", { sketch }))).toEqual({ sketch });
    expect(commands.workspace.getState().sketch).toBe(sketch);
  });
});

describe("sketch edits", () => {
  it("sketch.line.add adds a line and answers its ids", async () => {
    const s = await withSketch();
    const { added } = okResult<Added>(await s.commands.run("sketch.line.add", { start: { snap: "@origin" }, end: { x: 30, y: 0 }, length: "30" }));
    expect(added.lines).toHaveLength(1);
    expect(added.points).toHaveLength(2);
    expect(added.constraints.length).toBeGreaterThanOrEqual(2); // the coincident at the origin and the length dimension
    expect(undoDepth(s.store)).toBe(2);
  });

  it("sketch.line.add answers refused with the conflicting constraints, and nothing is committed", async () => {
    const s = await withSketch({ refuse: (sketch) => (sketch.lines.length > 0 ? "conflicting" : null) });
    const before = s.store.getSnapshot();
    const r = await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
    expect(r).toMatchObject({ ok: false, error: { code: "refused", details: { conflicting: ["k9"] } } });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("sketch.constraint.add and sketch.dimension.add name the other constraints that take part, in the message and in details.explained", async () => {
    // The stand-in refuses every sketch that has any constraint or dimension, and answers a request that asks to explain with its list.
    const s = await withSketch({ refuse: (sketch) => (sketch.constraints.length > 0 ? "redundant" : null), explained: ["k1", "d2"] });
    const { added } = okResult<Added>(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
    const line = added.lines[0]!;
    const before = s.store.getSnapshot();
    const constraint = await s.commands.run("sketch.constraint.add", { kind: "horizontal", refs: [line] });
    expect(constraint).toMatchObject({ ok: false, error: { code: "refused", details: { explained: ["k1", "d2"], redundant: ["d3"] } } });
    expect(!constraint.ok && constraint.error.message).toContain("Taking part with it: k1, d2.");
    const dimension = await s.commands.run("sketch.dimension.add", { kind: "distance", refs: [line], value: "10" });
    expect(dimension).toMatchObject({ ok: false, error: { code: "refused", details: { explained: ["k1", "d2"] } } });
    expect(!dimension.ok && dimension.error.message).toContain("Taking part with it: k1, d2.");
    expect(s.store.getSnapshot()).toBe(before);
    // Without a list from the engine the answer is as it was: no details.explained, no sentence about it.
    const quiet = await withSketch({ refuse: (sketch) => (sketch.constraints.length > 0 ? "redundant" : null) });
    const second = okResult<Added>(await quiet.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
    const answer = await quiet.commands.run("sketch.constraint.add", { kind: "horizontal", refs: [second.added.lines[0]!] });
    expect(!answer.ok && answer.error.details?.["explained"]).toBeUndefined();
    expect(!answer.ok && answer.error.message).not.toContain("Taking part");
  });

  it("sketch.rectangle.add adds four lines as one undo step; corners on one line are invalid", async () => {
    const s = await withSketch();
    const { added } = okResult<Added>(await s.commands.run("sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 20 } }));
    expect(added.lines).toHaveLength(4);
    expect(undoDepth(s.store)).toBe(2);
    expect(await s.commands.run("sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 0 } })).toMatchObject({ ok: false, error: { code: "invalid" } });
  });

  it("sketch.circle.add adds a circle; a negative diameter is invalid_params", async () => {
    const s = await withSketch();
    const { added } = okResult<Added>(await s.commands.run("sketch.circle.add", { center: { x: 5, y: 5 }, diameter: { value: 1, unit: "cm" } }));
    expect(added.circles).toHaveLength(1);
    expect(sketchOf(s, s.sketch).sketch.circles[0]!.radius).toBe(5);
    expect(await s.commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "-5" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "diameter", code: "notPositive" }] } },
    });
  });

  it("sketch.constraint.add adds a constraint; an unknown element is invalid, an unknown kind invalid_params", async () => {
    const s = await withSketch();
    const { added } = okResult<Added>(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 3 } }));
    const line = added.lines[0]!;
    const c = okResult<Added>(await s.commands.run("sketch.constraint.add", { kind: "horizontal", refs: [line] }));
    expect(c.added.constraints).toHaveLength(1);
    expect(await s.commands.run("sketch.constraint.add", { kind: "horizontal", refs: ["l999"] })).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(await s.commands.run("sketch.constraint.add", { kind: "banana", refs: [line] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("sketch.dimension.add and sketch.dimension.set read values with the document unit", async () => {
    const s = await withSketch();
    const { added } = okResult<Added>(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
    const dim = okResult<Added>(await s.commands.run("sketch.dimension.add", { kind: "distance", refs: [added.lines[0]!], value: "25" }));
    const id = dim.added.constraints[0]!;
    okResult(await s.commands.run("document.setUnits", { lengthUnit: "cm" }));
    expect(okResult(await s.commands.run("sketch.dimension.set", { dimension: id, value: "3" }))).toEqual({ dimension: id, value: { value: 30, unit: "mm" } });
    const stored = sketchOf(s, s.sketch).sketch.constraints.find((c) => c.id === id);
    expect(stored).toMatchObject({ kind: "distance", value: { value: 30, unit: "mm" }, driving: true });
  });

  it("sketch.dimension.add refuses an angle value for a length; sketch.dimension.set answers not_found", async () => {
    const s = await withSketch();
    const { added } = okResult<Added>(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
    expect(await s.commands.run("sketch.dimension.add", { kind: "distance", refs: [added.lines[0]!], value: "30°" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "value", code: "wrongUnit" }] } },
    });
    expect(await s.commands.run("sketch.dimension.set", { dimension: "d999", value: "3" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await s.commands.run("sketch.dimension.set", { dimension: added.lines[0]!, value: "3" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("sketch.remove removes elements; an unknown id is not_found and changes nothing", async () => {
    const s = await withSketch();
    const { added } = okResult<Added>(await s.commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "10" }));
    const before = s.store.getSnapshot();
    expect(await s.commands.run("sketch.remove", { ids: [added.circles[0]!, "c999"] })).toMatchObject({ ok: false, error: { code: "not_found", details: { ids: ["c999"] } } });
    expect(s.store.getSnapshot()).toBe(before);
    okResult(await s.commands.run("sketch.remove", { ids: added.circles }));
    expect(sketchOf(s, s.sketch).sketch.circles).toEqual([]);
  });
});

describe("extrude.create and extrude.edit", () => {
  it("extrude.create extrudes the only closed area as one undo step", async () => {
    const { commands, store } = setup();
    const sketch = await withRectangle(commands);
    const depth = undoDepth(store);
    const { feature, body } = okResult<{ feature: string; body: string }>(await commands.run("extrude.create", { sketch, distance: "15" }));
    const step = store.getSnapshot().timeline.find((f) => f.id === feature) as ExtrudeFeature;
    expect(step).toMatchObject({ type: "extrude", distance: { value: 15, unit: "mm" }, extent: "oneSide", body });
    expect(store.getSnapshot().components[0]!.bodies.map((b) => b.id)).toEqual([body]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("extrude.create commits nothing when the engine refuses the step", async () => {
    const { commands, store } = setup();
    const sketch = await withRectangle(commands);
    const before = store.getSnapshot();
    const r = await commands.run("extrude.create", { sketch, distance: "999" });
    expect(r).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "kernel_failed" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("extrude.create needs a region when there are several, refuses an unknown one and a negative symmetric thickness", async () => {
    const { commands, store } = setup();
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
    okResult(await commands.run("sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 20 } }));
    const circle = okResult<Added>(await commands.run("sketch.circle.add", { center: { x: 80, y: 0 }, diameter: "10" })).added.circles[0]!;
    expect(await commands.run("extrude.create", { sketch })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "sketch_open" } } });
    okResult(await commands.run("sketch.finish"));
    expect(await commands.run("extrude.create", { sketch })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "region", code: "ambiguous" }] } } });
    expect(await commands.run("extrude.create", { sketch, region: "nope" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("extrude.create", { sketch: "f999" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("extrude.create", { sketch, region: circle, extent: "symmetric", distance: "-4" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "distance", code: "notPositive" }] } },
    });
    const { feature } = okResult<{ feature: string }>(await commands.run("extrude.create", { sketch, region: circle, extent: "symmetric", distance: "4" }));
    expect(store.getSnapshot().timeline.find((f) => f.id === feature)).toMatchObject({ profile: { sketch, region: circle }, extent: "symmetric" });
  });

  it("extrude.edit changes the distance in place as one undo step; unknown step and empty change are refused", async () => {
    const { commands, store } = setup();
    const sketch = await withRectangle(commands);
    const { feature } = okResult<{ feature: string }>(await commands.run("extrude.create", { sketch, distance: "15" }));
    const depth = undoDepth(store);
    okResult(await commands.run("extrude.edit", { feature, distance: { value: 2, unit: "cm" }, extent: "symmetric" }));
    expect(store.getSnapshot().timeline.find((f) => f.id === feature)).toMatchObject({ distance: { value: 20, unit: "mm" }, extent: "symmetric" });
    expect(store.getSnapshot().timeline.map((f) => f.id).indexOf(feature)).toBe(1);
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("extrude.edit", { feature: "f999", distance: "5" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("extrude.edit", { feature })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("extrude.edit", { feature, distance: "-5" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "notPositive" }] } } });
  });

  it("extrude.edit is unavailable without an extrusion", async () => {
    const { commands } = setup();
    expect(await commands.run("extrude.edit", { feature: "f1", distance: "5" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_extrusion" } } });
  });
});

describe("file commands", () => {
  it("are declared but unavailable without a file service", async () => {
    const { commands } = setup();
    for (const id of ["document.new", "document.open", "document.save", "document.saveAs"]) {
      expect(await commands.run(id, {})).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_file_service" } } });
    }
  });

  it("call the file service once one is provided, with the opaque token", async () => {
    const { commands } = setup();
    const calls: unknown[] = [];
    const service: FileService = {
      newDocument: async () => (calls.push("new"), {}),
      open: async (p) => (calls.push(["open", p]), { opened: true }),
      importFile: async () => (calls.push("import"), {}),
      pickProject: async () => null,
      save: async () => (calls.push("save"), {}),
      saveAs: async (p) => (calls.push(["saveAs", p]), {}),
    };
    commands.workspace.provideFiles(service);
    expect(okResult(await commands.run("document.open", { token: "t-1" }))).toEqual({ opened: true });
    okResult(await commands.run("document.saveAs", {}));
    okResult(await commands.run("import.open", {}));
    expect(calls).toEqual([["open", { token: "t-1" }], ["saveAs", {}], "import"]);
    expect(await commands.run("document.open", { path: "C:/x.hcube" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  // Review 1.1, finding 4: Ctrl+S while a value field holds an undo group open must save, not vanish.
  it("save and save as run while a gesture's undo group is open; new and open still answer busy", async () => {
    const { commands, store } = setup();
    const calls: string[] = [];
    commands.workspace.provideFiles({
      newDocument: async () => (calls.push("new"), {}),
      importFile: async () => (calls.push("import"), {}),
      pickProject: async () => null,
      open: async () => (calls.push("open"), {}),
      save: async () => (calls.push("save"), {}),
      saveAs: async () => (calls.push("saveAs"), {}),
    });
    const group = store.beginGroup();
    okResult(await commands.run("document.save", {}));
    okResult(await commands.run("document.saveAs", {}));
    expect(await commands.run("document.new", {})).toMatchObject({ ok: false, error: { code: "busy", details: { reason: "undo_group_open" } } });
    expect(await commands.run("document.open", {})).toMatchObject({ ok: false, error: { code: "busy" } });
    group.close();
    expect(calls).toEqual(["save", "saveAs"]);
  });
});
