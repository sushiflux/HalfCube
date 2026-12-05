// The commands that belong to the curves: the generic command sketch.<shape>.add of every shape that describes itself
// (ShapeModule.command), sketch.element.linetype, and the existing commands taught the new kinds (constraints with three references, the
// new dimension kinds, removing an arc, the ids a command added).
import { describe, expect, it } from "vitest";
import { commandWord, defineShapeCommands } from "../../../app/src/commands/builtin-sketch.ts";
import { CommandRegistry, CommandWorkspace, failParams, param } from "../../../app/src/commands/index.ts";
import { resolveQuantity } from "../../../app/src/commands/params.ts";
import { withSketch } from "../../../app/src/model/doc-edit.ts";
import { defineShapeCommand, type ShapeModule } from "../../../app/src/model/sketch-shape.ts";
import { shapeIds, shapeModule } from "../../../app/src/model/sketch-shape-registry.ts";
import type { SketchData, SketchFeature } from "../../../app/src/document/types.ts";
import { FakeEditor } from "../sketch/fakes.ts";
import { okResult, setup } from "./helpers.ts";

type Added = { added: Record<string, string[] | undefined> };

/** A shape that describes itself: a circle-like input made from a centre and a length. */
const arcShape = (id = "arcCenter"): ShapeModule =>
  ({
    id,
    step: "arc",
    build: () => undefined,
    command: defineShapeCommand({
      params: param.object({ center: param.point(), radius: param.quantity("length", { sign: "positive" }), construction: param.optional(param.boolean()) }),
      input: (p, env) => {
        // A length the document's unit means: read once more through the same reader, like a command that needs it twice.
        const again = resolveQuantity({ value: p.radius.value, unit: "mm" }, "length", env, "radius", "positive");
        if (!again.ok) failParams(again.issues);
        return { center: p.center, radius: p.radius, ...(p.construction !== undefined ? { construction: p.construction } : {}) } as never;
      },
    }),
  }) as unknown as ShapeModule;

function bare() {
  const s = setup();
  const registry = new CommandRegistry({ model: s.model, store: s.store, workspace: new CommandWorkspace(s.store) });
  return { ...s, registry };
}

describe("the generic command of a shape", () => {
  it("is defined as sketch.<shape>.add for a shape with a command description, and only for those", () => {
    const { registry } = bare();
    defineShapeCommands(registry, [arcShape(), { id: "plain", step: "line", build: () => undefined } as unknown as ShapeModule]);
    expect(registry.has("sketch.arcCenter.add")).toBe(true);
    expect(registry.has("sketch.plain.add")).toBe(false);
    const info = registry.list().find((c) => c.id === "sketch.arcCenter.add")!;
    expect(info).toMatchObject({ title: "commands.sketch.arcCenter.add", undo: "group" });
    expect(JSON.stringify(info.params)).toContain("radius");
  });

  it("needs an open sketch, like every edit", async () => {
    const { registry } = bare();
    defineShapeCommands(registry, [arcShape()]);
    expect(registry.availability("sketch.arcCenter.add")).toMatchObject({ available: false, reason: "no_open_sketch" });
    expect(await registry.run("sketch.arcCenter.add", { center: { x: 0, y: 0 }, radius: "5 mm" })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });

  it("checks the parameters against the description, then hands the shape its input through the editor", async () => {
    const { registry } = bare();
    defineShapeCommands(registry, [arcShape()]);
    const editor = new FakeEditor();
    registry.workspace.attachSketch(editor);
    expect(await registry.run("sketch.arcCenter.add", { center: { x: 0, y: 0 } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await registry.run("sketch.arcCenter.add", { center: { x: 0, y: 0 }, radius: -3 })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(editor.calls.filter((c) => c.name === "addShape")).toEqual([]);
    const ok = await registry.run("sketch.arcCenter.add", { center: { x: 1, y: 2 }, radius: "5 mm", construction: true });
    expect(ok).toMatchObject({ ok: true });
    expect(editor.calls.filter((c) => c.name === "addShape")).toEqual([
      { name: "addShape", args: ["arcCenter", { center: { x: 1, y: 2 }, radius: { value: 5, unit: "mm" }, construction: true }] },
    ]);
  });

  it("answers what the editor refuses, with the editor's reason", async () => {
    const { registry } = bare();
    defineShapeCommands(registry, [arcShape()]);
    const editor = new FakeEditor();
    editor.refuse = () => ({ ok: false, reason: "invalid", message: "No such arc." });
    registry.workspace.attachSketch(editor);
    expect(await registry.run("sketch.arcCenter.add", { center: { x: 0, y: 0 }, radius: 5 })).toMatchObject({ ok: false });
  });

  it("is one undo step: the command's group is closed when it ends", async () => {
    const { registry, store } = bare();
    defineShapeCommands(registry, [arcShape()]);
    registry.workspace.attachSketch(new FakeEditor());
    await registry.run("sketch.arcCenter.add", { center: { x: 0, y: 0 }, radius: 5 });
    expect(store.grouping).toBe(false);
  });

  it("refuses a shape whose id a command has already: defined twice", () => {
    const { registry } = bare();
    defineShapeCommands(registry, [arcShape()]);
    expect(() => defineShapeCommands(registry, [arcShape()])).toThrow(/"sketch.arcCenter.add" is defined twice/);
  });

  it("is built into the real registry for the shapes of the folder (the line, rectangle and circle keep their own commands), under the camel case word of the id", () => {
    for (const id of shapeIds) {
      const module = shapeModule(id)!;
      const { commands } = setup();
      expect([id, commands.has(`sketch.${commandWord(id)}.add`)]).toEqual([id, module.command !== undefined || ["line", "rectangle", "circle"].includes(id)]);
    }
  });

  it("turns a hyphen of the shape id into a capital letter and leaves every other id as it is", () => {
    expect(commandWord("line-midpoint")).toBe("lineMidpoint");
    expect(commandWord("rectangle-center")).toBe("rectangleCenter");
    expect(commandWord("circle-tan")).toBe("circleTan");
    expect(commandWord("rectangle3p")).toBe("rectangle3p");
    expect(commandWord("circle")).toBe("circle");
  });
});

async function withSketchOpen() {
  const s = setup();
  const { sketch } = okResult<{ sketch: string }>(await s.commands.run("sketch.create", { plane: "xy" }));
  return { ...s, sketch };
}
const sketchOf = (s: { store: { getSnapshot(): { timeline: unknown[] } } }, id: string) => (s.store.getSnapshot().timeline as SketchFeature[]).find((f) => f.id === id)!.sketch;

describe("sketch.element.linetype", () => {
  it("makes a line a centre line and back, in one undo step each, without a sketch step", async () => {
    const s = await withSketchOpen();
    const { added } = okResult<Added>(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
    const line = added.lines![0]!;
    const steps = sketchOf(s, s.sketch).steps!.length;
    expect(okResult(await s.commands.run("sketch.element.linetype", { ids: [line], type: "centerline" }))).toMatchObject({ added: { points: [], lines: [] } });
    expect(sketchOf(s, s.sketch).lines[0]).toMatchObject({ construction: true, role: "centerline" });
    await s.commands.run("sketch.element.linetype", { ids: [line], type: "normal" });
    expect(sketchOf(s, s.sketch).lines[0]).toMatchObject({ construction: false });
    expect(sketchOf(s, s.sketch).steps).toHaveLength(steps);
    await s.commands.run("edit.undo");
    expect(sketchOf(s, s.sketch).lines[0]).toMatchObject({ construction: true, role: "centerline" });
  });

  it("refuses a type that does not exist, an empty list and an element without a line type", async () => {
    const s = await withSketchOpen();
    const { added } = okResult<Added>(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
    expect(await s.commands.run("sketch.element.linetype", { ids: [added.lines![0]!], type: "dashed" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("sketch.element.linetype", { ids: [], type: "construction" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("sketch.element.linetype", { ids: [added.points![0]!], type: "construction" })).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(await s.commands.run("sketch.element.linetype", { ids: ["l999"], type: "construction" })).toMatchObject({ ok: false, error: { code: "invalid" } });
  });

  it("needs an open sketch", async () => {
    const { commands } = setup();
    expect(await commands.run("sketch.element.linetype", { ids: ["l1"], type: "construction" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_open_sketch" } } });
  });

  it("lists the three types in its description", () => {
    const { commands } = setup();
    expect(JSON.stringify(commands.list().find((c) => c.id === "sketch.element.linetype")!.params)).toContain("centerline");
  });
});

/** A sketch with a line and an arc, put into the document directly (the shapes that draw arcs come with the tool packages). */
async function withArc() {
  const s = await withSketchOpen();
  okResult(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
  const lineSketch = sketchOf(s, s.sketch);
  const withArcs: SketchData = {
    ...lineSketch,
    points: [...lineSketch.points, { id: "p900", x: 10, y: 10 }, { id: "p901", x: 20, y: 10 }, { id: "p902", x: 10, y: 20 }],
    arcs: [{ id: "r900", center: "p900", start: "p901", end: "p902", construction: false }],
    steps: [...(lineSketch.steps ?? []), { id: "s900", kind: "arc", members: ["p900", "p901", "p902", "r900"], number: 1 }],
    shapeCounts: { ...lineSketch.shapeCounts, arc: 1 },
  };
  s.store.commit((doc) => withSketch(doc, s.sketch, withArcs));
  return { ...s, line: lineSketch.lines[0]!.id };
}

describe("the existing commands know the new kinds", () => {
  it("sketch.constraint.add takes the new kinds and up to three references", async () => {
    const s = await withArc();
    expect(okResult<Added>(await s.commands.run("sketch.constraint.add", { kind: "concentric", refs: ["r900", "r900"] })).added.constraints).toHaveLength(1);
    expect(await s.commands.run("sketch.constraint.add", { kind: "midpoint", refs: ["p900", s.line] })).toMatchObject({ ok: true });
    expect(await s.commands.run("sketch.constraint.add", { kind: "symmetric", refs: ["p901", "p902", s.line] })).toMatchObject({ ok: true });
    expect(await s.commands.run("sketch.constraint.add", { kind: "tangent", refs: [s.line, "r900"] })).toMatchObject({ ok: true });
    expect(await s.commands.run("sketch.constraint.add", { kind: "symmetric", refs: ["p901", "p902", s.line, "p900"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("sketch.constraint.add", { kind: "tangent", refs: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(sketchOf(s, s.sketch).constraints.map((c) => c.kind)).toEqual(["concentric", "midpoint", "symmetric", "tangent"]);
  });

  it("sketch.dimension.add takes arcLength, majorRadius and minorRadius with a value greater than 0", async () => {
    const s = await withArc();
    expect(await s.commands.run("sketch.dimension.add", { kind: "arcLength", refs: ["r900"], value: "12 mm" })).toMatchObject({ ok: true });
    expect(await s.commands.run("sketch.dimension.add", { kind: "radius", refs: ["r900"], value: "5 mm" })).toMatchObject({ ok: true });
    expect(await s.commands.run("sketch.dimension.add", { kind: "arcLength", refs: ["r900"], value: "0 mm" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("sketch.dimension.add", { kind: "arcLength", refs: ["r900"], value: "-3 mm" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(sketchOf(s, s.sketch).constraints.map((c) => c.kind)).toEqual(["arcLength", "radius"]);
  });

  it("sketch.dimension.add puts the label of a dimension of an arc next to it when none is given", async () => {
    const s = await withArc();
    okResult(await s.commands.run("sketch.dimension.add", { kind: "radius", refs: ["r900"], value: "10 mm" }));
    const d = sketchOf(s, s.sketch).constraints[0]! as { label: { x: number; y: number } };
    // The arc has its centre at (10, 10) and radius 10: the number sits at its right-hand rim point, 5 mm up: (1, 0.5) of the radius.
    expect(d.label.x).toBeCloseTo(1, 9);
    expect(d.label.y).toBeCloseTo(0.5, 9);
  });

  it("sketch.dimension.add puts the length of an arc beyond the middle of the arc, 8 mm out, when no label is given", async () => {
    const s = await withArc();
    okResult(await s.commands.run("sketch.dimension.add", { kind: "arcLength", refs: ["r900"], value: "12 mm" }));
    const d = sketchOf(s, s.sketch).constraints[0]! as { label: { x: number; y: number } };
    // Stored relative to the arc: x is the share of its angle from the start (0.5: the middle), y the mm radially outwards.
    expect(d.label.x).toBeCloseTo(0.5, 9);
    expect(d.label.y).toBeCloseTo(8, 9);
  });

  it("sketch.dimension.add gives the two radii of an ellipse places of their own, beyond the end of each semi-axis", async () => {
    const s = await withArc();
    const sketch = sketchOf(s, s.sketch);
    s.store.commit((doc) =>
      withSketch(doc, s.sketch, {
        ...sketch,
        points: [...sketch.points, { id: "p910", x: 0, y: 50 }, { id: "p911", x: 30, y: 50 }, { id: "p912", x: 0, y: 62 }],
        ellipses: [{ id: "e910", center: "p910", majorEnd: "p911", minorEnd: "p912", construction: false }],
      }),
    );
    // The editor learns of the ellipse put into the store with its first edit: an unrelated one comes first.
    okResult(await s.commands.run("sketch.dimension.add", { kind: "arcLength", refs: ["r900"], value: "12 mm" }));
    okResult(await s.commands.run("sketch.dimension.add", { kind: "minorRadius", refs: ["e910"], value: "12 mm" }));
    okResult(await s.commands.run("sketch.dimension.add", { kind: "majorRadius", refs: ["e910"], value: "30 mm" }));
    const labels = sketchOf(s, s.sketch).constraints.filter((c) => c.kind === "majorRadius" || c.kind === "minorRadius") as unknown as { kind: string; label: { x: number; y: number } }[];
    // Stored as multiples of the major radius (30 mm) from the centre: the major number 10 mm beyond the major end (40 mm along the axis), the minor one 8 mm beyond the minor end (20 mm along the minor axis).
    const at = (kind: string) => labels.find((l) => l.kind === kind)!.label;
    expect(at("majorRadius").x).toBeCloseTo(40 / 30, 9);
    expect(at("majorRadius").y).toBeCloseTo(0, 9);
    expect(at("minorRadius").x).toBeCloseTo(0, 9);
    expect(at("minorRadius").y).toBeCloseTo(20 / 30, 9);
  });

  it("sketch.remove deletes an arc with its points and a constraint on it, and still names an id the sketch does not have", async () => {
    const s = await withArc();
    await s.commands.run("sketch.constraint.add", { kind: "concentric", refs: ["r900", "r900"] });
    expect(await s.commands.run("sketch.remove", { ids: ["r900"] })).toMatchObject({ ok: true });
    const after = sketchOf(s, s.sketch);
    expect("arcs" in after).toBe(false);
    expect(after.points).toHaveLength(2);
    expect(after.constraints).toEqual([]);
    expect(await s.commands.run("sketch.remove", { ids: ["r900"] })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "r900" } } });
  });

  it("sketch.remove accepts the id of a text or a pattern as an element of the sketch", async () => {
    const s = await withArc();
    s.store.commit((doc) => withSketch(doc, s.sketch, { ...sketchOf(s, s.sketch), patterns: [{ id: "m950", kind: "circular", sources: ["r900"], count1: 2, center: "p900", angle: { value: 90, unit: "deg" }, instances: [{ index: [1], copies: [] }] }] }));
    expect(await s.commands.run("sketch.remove", { ids: ["m950"] })).toMatchObject({ ok: true });
    expect("patterns" in sketchOf(s, s.sketch)).toBe(false);
    expect(sketchOf(s, s.sketch).arcs).toHaveLength(1);
  });
});

describe("the ids a command added", () => {
  it("name the new curves of the other kinds, and only when there are some (an old answer keeps its four lists)", async () => {
    const s = await withArc();
    const plain = okResult<Added>(await s.commands.run("sketch.line.add", { start: { x: 50, y: 0 }, end: { x: 60, y: 0 } }));
    expect(Object.keys(plain.added).sort()).toEqual(["circles", "constraints", "lines", "points"]);
  });

  it("are computed by addedIds for every list", async () => {
    const { addedIds } = await import("../../../app/src/commands/common.ts");
    const before: SketchData = { points: [], lines: [], circles: [], constraints: [], arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }] };
    const after: SketchData = {
      points: [{ id: "p9", x: 0, y: 0 }],
      lines: [],
      circles: [],
      constraints: [],
      arcs: [...before.arcs!, { id: "r2", center: "p1", start: "p2", end: "p3", construction: false }],
      ellipses: [{ id: "e1", center: "p1", majorEnd: "p2", minorEnd: "p3", construction: false }],
      texts: [],
    };
    expect(addedIds(before, after)).toEqual({ points: ["p9"], lines: [], circles: [], constraints: [], arcs: ["r2"], ellipses: ["e1"] });
    expect(addedIds(undefined, undefined)).toEqual({ points: [], lines: [], circles: [], constraints: [] });
  });
});
