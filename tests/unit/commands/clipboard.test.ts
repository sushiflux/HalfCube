// The commands behind Ctrl+C and Ctrl+V (E121 and E130): clipboard.copy puts bodies or sketch elements on the program's own clipboard,
// clipboard.paste puts the copy at a target in one undo step, with no dialog. Bodies become a move step with copy and the vector from the original's anchor
// to the target; sketch elements go into the open sketch they came from. The geometry of the placement is tested in tests/unit/clipboard/place.test.ts and
// against the real engine in tests/unit/engine/clipboard-engine.test.ts; here the stand-in engine answers and the shown model's bodies are told.
import { describe, expect, it, vi } from "vitest";
import { clipboardOf } from "../../../app/src/clipboard/store.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument, MoveFeature, SketchData, SketchFeature } from "../../../app/src/document/types.ts";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const moves = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is MoveFeature => f.type === "move");

/** Two bodies made from the same sketch (b1 10 mm high, b2 5 mm): enough to name them; the stand-in engine builds nothing, so the shown model is told below. */
function twoBodies(): HalfCubeDocument {
  const base = document(rectangle(3));
  return {
    ...base,
    components: [{ id: "root", name: "Teil", bodies: [...base.components[0]!.bodies, { id: "b2", name: "Körper2", createdBy: "f3", visible: true }] }],
    timeline: [
      ...base.timeline,
      { id: "f3", type: "extrude" as const, name: "Extrusion2", component: "root", profile: { sketch: "f1", region: "l1,l2,l3,l4" }, extent: "oneSide" as const, distance: mmQ(5), operation: "newBody" as const, body: "b2" },
    ],
  };
}

type Boxes = Record<string, readonly [readonly [number, number, number], readonly [number, number, number]]>;
/** The shown model has these bodies with these boxes (the stand-in engine sends none). */
function showBodies(model: HalfCubeModelImpl, boxes: Boxes): void {
  const real = model.getModelView();
  vi.spyOn(model, "getModelView").mockReturnValue({
    ...real,
    bodies: Object.entries(boxes).map(([id, [min, max]]) => ({ id, bbox: { min: { x: min[0], y: min[1], z: min[2] }, max: { x: max[0], y: max[1], z: max[2] } } })),
  } as never);
}

// b1: 40 x 20 x 10 from (10, 10, 0): its anchor is (30, 20, 5). b2: 10 x 10 x 5 from the origin.
const BOXES: Boxes = { b1: [[10, 10, 0], [50, 30, 10]], b2: [[0, 0, 0], [10, 10, 5]] };

function withBodies() {
  const s = setup();
  s.store.commit(twoBodies());
  showBodies(s.model, BOXES);
  return s;
}

describe("clipboard.copy", () => {
  it("puts bodies on the clipboard without changing the document or making an undo step, and names them for the message that a missing original needs", async () => {
    const { commands, store } = withBodies();
    const before = store.getSnapshot();
    const depth = undoDepth(store);
    expect(okResult(await commands.run("clipboard.copy", { bodies: ["b1"] }))).toEqual({ kind: "bodies", count: 1 });
    expect(store.getSnapshot()).toBe(before);
    expect(undoDepth(store)).toBe(depth);
    expect(clipboardOf(store).get()).toEqual({ kind: "bodies", ids: ["b1"], names: ["Körper1"] });
  });

  it("takes exactly one of bodies and elements, and refuses a body the shown model does not have", async () => {
    const { commands, store } = withBodies();
    expect(await commands.run("clipboard.copy", {})).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("clipboard.copy", { bodies: ["b1"], elements: ["p1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("clipboard.copy", { bodies: ["b9"] })).toMatchObject({ ok: false, error: { code: "not_found", details: { reason: "copy_source_gone", ids: ["b9"] } } });
    expect(clipboardOf(store).get()).toBeNull();
  });

  it("copies sketch elements only from an open sketch", async () => {
    const { commands } = withBodies();
    expect(await commands.run("clipboard.copy", { elements: ["p1"] })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_open_sketch" } } });
  });

  it("replaces what was on the clipboard, and the clipboard is empty after another document is opened", async () => {
    const { commands, store } = withBodies();
    okResult(await commands.run("clipboard.copy", { bodies: ["b1"] }));
    okResult(await commands.run("clipboard.copy", { bodies: ["b2"] }));
    expect(clipboardOf(store).get()).toMatchObject({ ids: ["b2"] });
    store.load(createEmptyDocument({ rootName: "Teil", documentId: "doc-other" }));
    expect(clipboardOf(store).get()).toBeNull();
  });
});

describe("clipboard.paste of bodies", () => {
  it("is a move step with copy and the vector from the anchor of the original to the target point: one undo step, the copy listed as a body of the step", async () => {
    const { commands, store } = withBodies();
    okResult(await commands.run("clipboard.copy", { bodies: ["b1"] }));
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; bodies: string[]; vector: { x: number; y: number; z: number }; target: { kind: string } }>(await commands.run("clipboard.paste", { point: { x: 100, y: 70, z: 5 } }));
    // From the anchor (30, 20, 5) to (100, 70, 5).
    expect(r.vector).toEqual({ x: 70, y: 50, z: 0 });
    expect(r.target.kind).toBe("plane");
    const doc = store.getSnapshot();
    expect(moves(doc)).toMatchObject([{ id: r.feature, objects: ["b1"], copy: true, transform: { kind: "translate", vector: { x: { value: 70 }, y: { value: 50 }, z: { value: 0 } } } }]);
    expect(undoDepth(store)).toBe(depth + 1);
    // The copy is a body of its own, made by the step, under a new id; the original is untouched.
    const made = doc.components[0]!.bodies.filter((b) => b.createdBy === r.feature);
    expect(made.map((b) => b.id)).toEqual(r.bodies);
    expect(r.bodies).toHaveLength(1);
    expect(r.bodies).not.toContain("b1");
    expect(doc.components[0]!.bodies.find((b) => b.id === "b1")).toMatchObject({ createdBy: "f2" });
  });

  it("puts the copy on a surface: with a normal the box rests on the tangent plane there, moved and not turned", async () => {
    const { commands, store } = withBodies();
    okResult(await commands.run("clipboard.copy", { bodies: ["b1"] }));
    const r = okResult<{ vector: { x: number; y: number; z: number }; target: { kind: string; at: number[] } }>(await commands.run("clipboard.paste", { point: { x: 200, y: 100, z: 30 }, normal: { x: 0, y: 0, z: 2 } }));
    // The copy is 10 high: its centre is 5 above the face, over the hit point. The normal need not be a unit vector.
    expect(r.vector).toEqual({ x: 170, y: 80, z: 30 });
    expect(r.target).toMatchObject({ kind: "face", at: [200, 100, 30] });
    expect(moves(store.getSnapshot()).at(-1)!.transform).toMatchObject({ kind: "translate" });
  });

  it("can be pasted again and again: every paste is a step of its own made from the original as it is then, and the clipboard stays", async () => {
    const { commands, store } = withBodies();
    okResult(await commands.run("clipboard.copy", { bodies: ["b1"] }));
    okResult(await commands.run("clipboard.paste", { point: { x: 100, y: 20, z: 5 } }));
    okResult(await commands.run("clipboard.paste", { point: { x: 200, y: 20, z: 5 } }));
    const steps = moves(store.getSnapshot());
    expect(steps).toHaveLength(2);
    expect(steps.map((s) => s.objects)).toEqual([["b1"], ["b1"]]);
    expect(steps[1]!.transform).toMatchObject({ vector: { x: { value: 170 } } });
    expect(clipboardOf(store).get()).not.toBeNull();
  });

  it("copies several bodies as one group around their common anchor, in one step", async () => {
    const { commands, store } = withBodies();
    okResult(await commands.run("clipboard.copy", { bodies: ["b1", "b2"] }));
    // The box around both is (0, 0, 0) to (50, 30, 10): the anchor is (25, 15, 5).
    const r = okResult<{ vector: { x: number; y: number; z: number }; bodies: string[] }>(await commands.run("clipboard.paste", { point: { x: 125, y: 15, z: 5 } }));
    expect(r.vector).toEqual({ x: 100, y: 0, z: 0 });
    expect(r.bodies).toHaveLength(2);
    expect(moves(store.getSnapshot())).toMatchObject([{ objects: ["b1", "b2"], copy: true }]);
  });

  it("takes the original as it is when it is pasted: a body that grew since the copy moves the anchor", async () => {
    const { commands, model } = withBodies();
    okResult(await commands.run("clipboard.copy", { bodies: ["b2"] }));
    // b2 is now 40 wide: the anchor of the copy is the centre of the box as it is now.
    showBodies(model, { ...BOXES, b2: [[0, 0, 0], [40, 10, 5]] });
    const r = okResult<{ vector: { x: number } }>(await commands.run("clipboard.paste", { point: { x: 100, y: 5, z: 2.5 } }));
    expect(r.vector.x).toBe(80);
  });

  it("says why when the original is gone and changes nothing", async () => {
    const { commands, store, model } = withBodies();
    okResult(await commands.run("clipboard.copy", { bodies: ["b1"] }));
    showBodies(model, { b2: BOXES.b2! });
    const before = store.getSnapshot();
    const answer = await commands.run("clipboard.paste", { point: { x: 0, y: 0, z: 0 } });
    expect(answer).toMatchObject({ ok: false, error: { code: "not_found", details: { reason: "source_gone", ids: ["b1"], names: ["Körper1"] } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuses a copy that would lie exactly on its original, and a target far beyond the model limit, and changes nothing", async () => {
    const { commands, store } = withBodies();
    okResult(await commands.run("clipboard.copy", { bodies: ["b1"] }));
    const before = store.getSnapshot();
    expect(await commands.run("clipboard.paste", { point: { x: 30, y: 20, z: 5 } })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "on_original" } } });
    expect(await commands.run("clipboard.paste", { point: { x: 9e9, y: 0, z: 0 } })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "out_of_range" } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("needs the target point for bodies and refuses a zero normal", async () => {
    const { commands } = withBodies();
    okResult(await commands.run("clipboard.copy", { bodies: ["b1"] }));
    expect(await commands.run("clipboard.paste", {})).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("clipboard.paste", { point: { x: 1, y: 1, z: 1 }, normal: { x: 0, y: 0, z: 0 } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("is unavailable with an empty clipboard, and for bodies while a sketch is open", async () => {
    const { commands } = withBodies();
    expect(commands.availability("clipboard.paste")).toMatchObject({ available: false, reason: "clipboard_empty" });
    okResult(await commands.run("clipboard.copy", { bodies: ["b1"] }));
    expect(commands.availability("clipboard.paste")).toEqual({ available: true });
    okResult(await commands.run("sketch.create", { plane: "xy" }));
    expect(commands.availability("clipboard.paste")).toMatchObject({ available: false, reason: "sketch_open" });
    expect(await commands.run("clipboard.paste", { point: { x: 1, y: 1, z: 1 } })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "sketch_open" } } });
  });
});

describe("clipboard.paste of sketch elements", () => {
  async function withRectangle() {
    const s = setup();
    const { sketch } = okResult<{ sketch: string }>(await s.commands.run("sketch.create", { plane: "xy" }));
    const sketchOf = (): SketchData => (s.store.getSnapshot().timeline as SketchFeature[]).find((f) => f.id === sketch)!.sketch;
    const line = okResult<{ added: { lines?: string[] } }>(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 40, y: 0 } }));
    return { ...s, sketch, sketchOf, line: line.added.lines![0]! };
  }

  it("copies elements of the open sketch and pastes them with the centre of their rectangle at the target: one undo step of the sketch, the copy chosen", async () => {
    const s = await withRectangle();
    okResult(await s.commands.run("clipboard.copy", { elements: [s.line] }));
    expect(clipboardOf(s.store).get()).toEqual({ kind: "sketch", sketchId: s.sketch, ids: [s.line] });
    const lines = s.sketchOf().lines.length;
    const depth = undoDepth(s.store);
    const r = okResult<{ shift: { dx: number; dy: number }; chosen: string[]; added: { lines?: string[] } }>(await s.commands.run("clipboard.paste", { at: { x: 120, y: 30 } }));
    // The line runs from (0, 0) to (40, 0): its centre (20, 0) goes to (120, 30).
    expect(r.shift).toEqual({ dx: 100, dy: 30 });
    expect(s.sketchOf().lines).toHaveLength(lines + 1);
    expect(r.added.lines).toHaveLength(1);
    expect(r.chosen).toContain(r.added.lines![0]);
    expect(undoDepth(s.store)).toBe(depth + 1);
    // The copy is independent of its source: the source is where it was.
    const source = s.sketchOf().lines.find((l) => l.id === s.line)!;
    const a = s.sketchOf().points.find((p) => p.id === source.p1)!;
    expect([a.x, a.y]).toEqual([0, 0]);
  });

  it("copies the elements of a choice that also holds a dimension, and says so when a choice holds nothing but dimensions", async () => {
    const s = await withRectangle();
    okResult(await s.commands.run("sketch.dimension.add", { kind: "distance", refs: [s.line], value: "40" }));
    const dimension = s.sketchOf().constraints.at(-1)!.id;
    // The dimension of a chosen line goes along with the copy (the paste carries what lies inside the choice); it is no element of its own.
    expect(okResult(await s.commands.run("clipboard.copy", { elements: [s.line, dimension] }))).toMatchObject({ kind: "sketch", count: 1 });
    expect(clipboardOf(s.store).get()).toEqual({ kind: "sketch", sketchId: s.sketch, ids: [s.line] });
    // Nothing but a dimension: refused with its own reason, and what was on the clipboard stays.
    const answer = await s.commands.run("clipboard.copy", { elements: [dimension] });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "constraints_only" } } });
    expect(clipboardOf(s.store).get()).toEqual({ kind: "sketch", sketchId: s.sketch, ids: [s.line] });
  });

  it("says that nothing was copied, not that nothing was pasted, when a chosen element is not in the sketch", async () => {
    const s = await withRectangle();
    expect(await s.commands.run("clipboard.copy", { elements: ["p999"] })).toMatchObject({ ok: false, error: { code: "not_found", details: { reason: "copy_source_gone", ids: ["p999"] } } });
  });

  it("is unavailable without an open sketch, and never pastes into another sketch than the one the elements came from", async () => {
    const s = await withRectangle();
    okResult(await s.commands.run("clipboard.copy", { elements: [s.line] }));
    okResult(await s.commands.run("sketch.finish", {}));
    expect(s.commands.availability("clipboard.paste")).toMatchObject({ available: false, reason: "no_open_sketch" });
    const second = okResult<{ sketch: string }>(await s.commands.run("sketch.create", { plane: "xy" }));
    expect(second.sketch).not.toBe(s.sketch);
    const before = s.store.getSnapshot();
    expect(await s.commands.run("clipboard.paste", { at: { x: 1, y: 1 } })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "other_sketch", sketch: s.sketch } } });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("says why when a copied element is gone, and refuses a copy that would lie on its source", async () => {
    const s = await withRectangle();
    okResult(await s.commands.run("clipboard.copy", { elements: [s.line] }));
    const before = s.store.getSnapshot();
    // The centre of the line is (20, 0).
    expect(await s.commands.run("clipboard.paste", { at: { x: 20, y: 0 } })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "on_original" } } });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("says why when a copied element was deleted since the copy, and changes nothing", async () => {
    const s = await withRectangle();
    okResult(await s.commands.run("clipboard.copy", { elements: [s.line] }));
    okResult(await s.commands.run("sketch.remove", { ids: [s.line] }));
    const before = s.store.getSnapshot();
    expect(await s.commands.run("clipboard.paste", { at: { x: 5, y: 5 } })).toMatchObject({ ok: false, error: { code: "not_found", details: { reason: "source_gone", ids: [s.line] } } });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("needs the target point in the sketch", async () => {
    const s = await withRectangle();
    okResult(await s.commands.run("clipboard.copy", { elements: [s.line] }));
    expect(await s.commands.run("clipboard.paste", {})).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});

describe("the titles and the words", () => {
  it("has a title in both languages for both commands", () => {
    for (const language of ["de", "en"] as const) {
      const commandsTexts = (catalogues[language] as unknown as { commands: { clipboard: { copy: string; paste: string } } }).commands.clipboard;
      expect(commandsTexts.copy.length).toBeGreaterThan(3);
      expect(commandsTexts.paste.length).toBeGreaterThan(3);
    }
    expect(makeState("de").t("steps.clipboard.pasted")).toContain("Strg+Z");
    expect(makeState("en").t("steps.clipboard.pasted")).toContain("Ctrl+Z");
  });
});
