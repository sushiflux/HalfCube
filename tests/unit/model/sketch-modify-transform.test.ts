// Move, copy and scale (model/sketch-modify/move.ts, copy.ts, scale.ts) through the real editor with a stand-in engine that solves where the sketch
// is: what the selection means, which constraints and dimensions hold it back (and the refusal that names them), what a copy takes along, how a
// scaling carries dimensions, texts and patterns, and that each is one undo step (a move and a scaling record no step, a copy records "copy").
import { beforeAll, describe, expect, it } from "vitest";
import type { Quantity, SketchData } from "../../../app/src/document/types.ts";
import { checkMotion, chooseElements, moveMotion } from "../../../app/src/model/sketch-transform.ts";
import { registerShippedFonts } from "../fonts/font-files.ts";
import { mm, openWith } from "./copy-fixture.ts";

beforeAll(() => registerShippedFonts());

const dim = (id: string, number: number, kind: "distance" | "radius" | "distanceX", refs: string[], value: Quantity) =>
  ({ id, kind, refs, number, value, driving: true, label: { x: 0, y: 1 } }) as const;

/** A rectangle l1..l4 from (0, 0) to (10, 5) with its constraints and the two lengths d0 and d1, a coincident point on the origin, and a free circle with a radius dimension. */
function sketch(extra: Partial<SketchData> = {}): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 10, y: 0 },
      { id: "p3", x: 10, y: 5 },
      { id: "p4", x: 0, y: 5 },
      { id: "p5", x: 30, y: 0 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p2", p2: "p3", construction: false },
      { id: "l3", p1: "p3", p2: "p4", construction: false },
      { id: "l4", p1: "p4", p2: "p1", construction: false },
    ],
    circles: [{ id: "c1", center: "p5", radius: 2, construction: false }],
    constraints: [
      { id: "k1", kind: "horizontal", refs: ["l1"] },
      { id: "k2", kind: "vertical", refs: ["l2"] },
      { id: "k3", kind: "horizontal", refs: ["l3"] },
      { id: "k4", kind: "vertical", refs: ["l4"] },
      dim("d0", 0, "distance", ["l1"], mm(10)),
      dim("d1", 1, "distance", ["l2"], mm(5)),
      dim("d2", 2, "radius", ["c1"], mm(2)),
    ],
    steps: [{ id: "s1", kind: "rectangle", members: ["p1", "p2", "p3", "p4", "l1", "l2", "l3", "l4"], number: 1 }],
    shapeCounts: { rectangle: 1 },
    ...extra,
  };
}

const RECT = ["l1", "l2", "l3", "l4"];

async function open(data: SketchData = sketch()) {
  const s = await openWith(data);
  const modify = (id: string, input: Record<string, unknown>) => (s.editor as unknown as { modify(id: string, input: unknown): Promise<unknown> }).modify(id, input);
  const at = (id: string) => s.now().points.find((p) => p.id === id)!;
  return { ...s, modify, at };
}

describe("choosing what changes", () => {
  it("takes points and curves in their normal form: an end point of a chosen line is the line's", () => {
    const chosen = chooseElements(sketch(), ["l1", "p1", "c1"], "move");
    expect(chosen.sources).toEqual(["l1", "c1"]);
    expect([...chosen.points].sort()).toEqual(["p1", "p2", "p5"]);
    expect([...chosen.curves].sort()).toEqual(["c1", "l1"]);
  });

  it("refuses projected geometry, nothing, a twice chosen element and an unknown id", () => {
    expect(() => chooseElements(sketch(), ["@edge:3"], "move")).toThrowError(expect.objectContaining({ code: "modifyProjected" }));
    expect(() => chooseElements(sketch(), [], "move")).toThrowError(expect.objectContaining({ code: "copyNothing" }));
    expect(() => chooseElements(sketch(), ["l1", "l1"], "move")).toThrowError(expect.objectContaining({ code: "copyTwice" }));
    expect(() => chooseElements(sketch(), ["l99"], "move")).toThrowError(/no point or curve/);
  });
});

describe("what holds a selection", () => {
  it("nothing holds a rectangle with its own constraints and dimensions, moved or turned a half turn, or scaled with its lengths", () => {
    const chosen = chooseElements(sketch(), RECT, "move");
    expect(checkMotion(sketch(), chosen, moveMotion([0, 0], 0, 5, 3)).bound).toEqual([]);
    expect(checkMotion(sketch(), chosen, moveMotion([5, 2.5], 180, 0, 0)).bound).toEqual([]);
    const scaled = checkMotion(sketch(), chosen, { center: [0, 0], angle: 0, factor: 2, shift: [0, 0] });
    expect(scaled.bound).toEqual([]);
    expect([...scaled.scaled]).toEqual([["d0", 20], ["d1", 10]]);
  });

  it("a turn by another angle breaks the horizontal and vertical constraints of the selection itself", () => {
    const chosen = chooseElements(sketch(), RECT, "move");
    expect(checkMotion(sketch(), chosen, moveMotion([0, 0], 30, 0, 0)).bound.map((b) => b.id)).toEqual(["k1", "k2", "k3", "k4"]);
  });

  it("one line of the rectangle moved along the others keeps the verticals but not the length d1 (named by its dimension name)", () => {
    const chosen = chooseElements(sketch(), ["l3"], "move");
    const verdicts = checkMotion(sketch(), chosen, moveMotion([0, 0], 0, 0, 2));
    expect(verdicts.bound).toEqual([{ id: "d1", name: "d1", kind: "dimension" }]);
    expect(verdicts.kept.has("k2")).toBe(true);
  });

  it("a dimension to a point that stays holds the selection; a reference dimension does not", () => {
    const data = sketch({ constraints: [...sketch().constraints, dim("d3", 3, "distance", ["p1", "p5"], mm(30))] });
    const chosen = chooseElements(data, ["c1"], "move");
    expect(checkMotion(data, chosen, moveMotion([0, 0], 0, 0, 4)).bound.map((b) => b.name)).toEqual(["d3"]);
    const reference = sketch({ constraints: [...sketch().constraints, { ...dim("d3", 3, "distance", ["p1", "p5"], mm(30)), driving: false }] });
    expect(checkMotion(reference, chosen, moveMotion([0, 0], 0, 0, 4)).bound).toEqual([]);
  });

  it("a turn about a point that the dimension measures from keeps the distance", () => {
    const data = sketch({ constraints: [...sketch().constraints, dim("d3", 3, "distance", ["p1", "p5"], mm(30))] });
    const chosen = chooseElements(data, ["c1"], "move");
    expect(checkMotion(data, chosen, moveMotion([0, 0], 90, 0, 0)).bound).toEqual([]);
  });

  it("what it cannot measure holds only when everything it names goes along", () => {
    const data = sketch({
      splines: [{ id: "n1", degree: 3, poles: ["p1", "p2", "p3", "p4"], knots: [0, 1], mults: [4, 4], construction: false }],
      constraints: [{ id: "k9", kind: "tangent", refs: ["n1", "c1"] }],
    });
    expect(checkMotion(data, chooseElements(data, ["n1", "c1"], "move"), moveMotion([0, 0], 0, 1, 1)).bound).toEqual([]);
    expect(checkMotion(data, chooseElements(data, ["n1"], "move"), moveMotion([0, 0], 0, 1, 1)).bound.map((b) => b.id)).toEqual(["k9"]);
  });
});

describe("move", () => {
  it("moves a rectangle as one undo step and records no step", async () => {
    const s = await open();
    const before = s.store.getSnapshot();
    expect(await s.modify("move", { ids: RECT, dx: 5, dy: 3 })).toEqual({ ok: true });
    expect([s.at("p1").x, s.at("p1").y, s.at("p3").x, s.at("p3").y]).toEqual([5, 3, 15, 8]);
    expect(s.at("p5")).toMatchObject({ x: 30, y: 0 });
    expect(s.now().steps).toEqual(before && sketch().steps);
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("turns about a pivot and then shifts", async () => {
    const s = await open();
    expect(await s.modify("move", { ids: RECT, dx: 1, dy: 0, angle: 180, pivot: { x: 5, y: 2.5 } })).toEqual({ ok: true });
    expect(s.at("p1").x).toBeCloseTo(11, 9);
    expect(s.at("p1").y).toBeCloseTo(5, 9);
  });

  it("changes nothing and makes no undo step when the motion is none", async () => {
    const s = await open();
    expect(await s.modify("move", { ids: RECT, dx: 0, dy: 0 })).toEqual({ ok: true });
    expect(s.store.canUndo).toBe(false);
  });

  it("refuses a selection that a dimension holds, naming it, and changes nothing", async () => {
    const s = await open();
    const before = s.store.getSnapshot();
    expect(await s.modify("move", { ids: ["l3"], dx: 0, dy: 2 })).toMatchObject({ ok: false, reason: "invalid", code: "moveBound", params: { name: "d1" } });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("names every binding: a coincident point on the origin and the dimension", async () => {
    const data = sketch({ constraints: [...sketch().constraints, { id: "k5", kind: "coincident", refs: ["p1", "@origin"] }] });
    const s = await open(data);
    expect(await s.modify("move", { ids: RECT, dx: 5, dy: 0 })).toMatchObject({ ok: false, code: "moveBound", params: { name: "k5" } });
  });

  it("refuses projected geometry and a copy of a pattern", async () => {
    const s = await open();
    expect(await s.modify("move", { ids: ["@edge:3"], dx: 1, dy: 0 })).toMatchObject({ ok: false, code: "modifyProjected" });
    await s.editor.addShape("pattern", { kind: "rectangular", sources: ["c1"], count1: 2, spacing1: mm(20) });
    const copyId = s.now().patterns![0]!.instances[0]!.copies[0]!;
    expect(await s.modify("move", { ids: [copyId], dx: 1, dy: 0 })).toMatchObject({ ok: false, code: "modifyPatternCopy" });
    expect(await s.modify("move", { ids: [s.now().patterns![0]!.id], dx: 0, dy: 0 })).toEqual({ ok: true });
  });

  it("moves a pattern with its source and leaves out the copy that was chosen with it", async () => {
    const s = await open();
    await s.editor.addShape("pattern", { kind: "rectangular", sources: ["c1"], count1: 2, spacing1: mm(20) });
    const pattern = s.now().patterns![0]!;
    const copyId = pattern.instances[0]!.copies[0]!;
    expect(await s.modify("move", { ids: ["c1", copyId], dx: 0, dy: 4 })).toEqual({ ok: true });
    expect(s.at("p5").y).toBe(4);
  });
});

describe("a fixed element", () => {
  const fixed = (): SketchData => sketch({ constraints: [...sketch().constraints, { id: "k8", kind: "fix", refs: ["p5"] }, { id: "k9", kind: "fix", refs: ["l1"] }] });

  it("holds a move, a turn and a scaling back and is named; a point of a fixed line counts too", async () => {
    const s = await open(fixed());
    const before = s.store.getSnapshot();
    expect(await s.modify("move", { ids: ["c1"], dx: 0, dy: 3 })).toMatchObject({ ok: false, code: "moveBound", params: { name: "k8" } });
    expect(await s.modify("move", { ids: ["c1"], dx: 0, dy: 0, angle: 90, pivot: { x: 0, y: 0 } })).toMatchObject({ ok: false, code: "moveBound", params: { name: "k8" } });
    expect(await s.modify("scale", { ids: ["c1"], factor: 2, center: { x: 0, y: 0 } })).toMatchObject({ ok: false, code: "moveBound", params: { name: "k8" } });
    expect(await s.modify("move", { ids: RECT, dx: 5, dy: 3 })).toMatchObject({ ok: false, code: "moveBound", params: { name: "k9" } });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("holds a circle back that is scaled about its own centre: its size changes", async () => {
    const s = await open(sketch({ constraints: [...sketch().constraints, { id: "k8", kind: "fix", refs: ["c1"] }] }));
    expect(await s.modify("scale", { ids: ["c1"], factor: 2, center: { x: 30, y: 0 } })).toMatchObject({ ok: false, code: "moveBound", params: { name: "k8" } });
  });

  it("lets a motion pass that leaves it where it is: no motion, or a scaling about the fixed point", async () => {
    const s = await open(fixed());
    expect(await s.modify("move", { ids: ["c1"], dx: 0, dy: 0 })).toEqual({ ok: true });
    expect(s.store.canUndo).toBe(false);
    const free = await open(sketch({ constraints: [...sketch().constraints, { id: "k8", kind: "fix", refs: ["p5"] }] }));
    expect(await free.modify("scale", { ids: ["l1"], factor: 1 })).toEqual({ ok: true });
  });

  it("can be copied, and the copy does not take the fix along", async () => {
    const s = await open(fixed());
    expect(await s.modify("copy", { ids: ["c1", ...RECT], dx: 0, dy: 40 })).toEqual({ ok: true });
    expect(s.now().constraints.filter((c) => c.kind === "fix").map((c) => c.id)).toEqual(["k8", "k9"]);
    expect(s.now().circles).toHaveLength(2);
  });
});

describe("copy", () => {
  it("copies the rectangle with its constraints and dimensions inside, as the step copy, and leaves the original alone", async () => {
    const data = sketch({ constraints: [...sketch().constraints, { id: "k5", kind: "coincident", refs: ["p1", "@origin"] }] });
    const s = await open(data);
    const before = s.store.getSnapshot();
    expect(await s.modify("copy", { ids: RECT, dx: 0, dy: 20 })).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.lines).toHaveLength(8);
    expect(sk.points.find((p) => p.id === "p1")).toMatchObject({ x: 0, y: 0 });
    const made = sk.lines.slice(4);
    const corner = sk.points.find((p) => p.id === made[0]!.p1)!;
    expect([corner.x, corner.y]).toEqual([0, 20]);
    expect(sk.constraints.filter((c) => c.kind === "horizontal" || c.kind === "vertical")).toHaveLength(8);
    // Not the coincident constraint to the origin, nor the circle's radius dimension.
    expect(sk.constraints.filter((c) => c.kind === "coincident")).toHaveLength(1);
    expect(sk.constraints.filter((c) => c.kind === "distance" || c.kind === "radius")).toHaveLength(5);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "copy", number: 1 });
    expect(sk.steps!.at(-1)!.members).toEqual(expect.arrayContaining(made.map((l) => l.id)));
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("gives the copied dimensions names of their own and a formula that names a copied dimension names its copy", async () => {
    const data = sketch();
    const d1 = data.constraints.find((c) => c.id === "d1") as { value: Quantity };
    d1.value = { value: 5, unit: "mm", expression: "d0 / 2" };
    const s = await open(data);
    expect(await s.modify("copy", { ids: RECT, dx: 20, dy: 0 })).toEqual({ ok: true });
    const dims = s.now().constraints.filter((c) => c.kind === "distance") as { number: number; value: Quantity }[];
    expect(dims.map((d) => d.number)).toEqual([0, 1, 3, 4]);
    expect(dims[3]!.value).toEqual({ value: 5, unit: "mm", expression: "d3 / 2" });
    expect(dims[1]!.value.expression).toBe("d0 / 2");
  });

  it("a turned copy leaves the horizontal and vertical constraints behind, keeps the lengths", async () => {
    const s = await open();
    expect(await s.modify("copy", { ids: RECT, dx: 0, dy: 20, angle: 30, pivot: { x: 0, y: 0 } })).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.constraints.filter((c) => c.kind === "horizontal" || c.kind === "vertical")).toHaveLength(4);
    expect(sk.constraints.filter((c) => c.kind === "distance")).toHaveLength(4);
    const q = sk.points.find((p) => p.id === sk.lines[5]!.p2)!;
    expect(Math.hypot(q.x - sk.points.find((p) => p.id === sk.lines[5]!.p1)!.x, q.y - sk.points.find((p) => p.id === sk.lines[5]!.p1)!.y)).toBeCloseTo(5, 9);
  });

  it("copies a pattern selected whole as a pattern of its own, and a lone copy of a pattern as an ordinary element", async () => {
    const s = await open();
    await s.editor.addShape("pattern", { kind: "rectangular", sources: ["c1"], count1: 3, spacing1: mm(20) });
    expect(await s.modify("copy", { ids: [s.now().patterns![0]!.id], dx: 0, dy: 30 })).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.patterns).toHaveLength(2);
    expect(sk.patterns![1]).toMatchObject({ kind: "rectangular", count1: 3, spacing1: { value: 20 } });
    expect(sk.patterns![1]!.sources).not.toEqual(sk.patterns![0]!.sources);
    expect(sk.patterns![1]!.instances).toHaveLength(2);
    const lone = sk.patterns![0]!.instances[0]!.copies[0]!;
    const before = s.now().circles.length;
    expect(await s.modify("copy", { ids: [lone], dx: 0, dy: -30 })).toEqual({ ok: true });
    expect(s.now().circles).toHaveLength(before + 1);
    expect(s.now().patterns).toHaveLength(2);
  });

  it("copies a pattern with all its places (the copied values of the sketch leave room), and refuses a copy on its source", async () => {
    const s = await open();
    await s.editor.addShape("pattern", { kind: "rectangular", sources: ["c1"], count1: 201, spacing1: mm(1) });
    expect(await s.modify("copy", { ids: [s.now().patterns![0]!.id], dx: 0, dy: 30 })).toEqual({ ok: true });
    expect(s.now().patterns).toHaveLength(2);
    expect(await s.modify("copy", { ids: RECT, dx: 0, dy: 0 })).toMatchObject({ ok: false, code: "copyNoMove" });
  });

  it("copies projected geometry as ordinary geometry, and refuses it without the face's edges", async () => {
    const s = await open();
    const projected = {
      points: [{ id: "@vertex:a", x: 100, y: 0 }, { id: "@vertex:b", x: 100, y: 10 }],
      lines: [{ id: "@edge:1", p1: "@vertex:a", p2: "@vertex:b" }],
      circles: [],
      arcs: [],
    };
    expect(await s.modify("copy", { ids: ["@edge:1"], dx: 5, dy: 0 })).toMatchObject({ ok: false, code: "modifyProjected" });
    expect(await s.modify("copy", { ids: ["@edge:1"], dx: 5, dy: 0, projected })).toEqual({ ok: true });
    const line = s.now().lines.at(-1)!;
    expect(s.now().points.find((p) => p.id === line.p1)).toMatchObject({ x: 105, y: 0 });
  });
});

describe("scale", () => {
  it("scales the rectangle about a point with its lengths, as one undo step without a step of its own", async () => {
    const s = await open();
    const before = s.store.getSnapshot();
    expect(await s.modify("scale", { ids: RECT, factor: 2, center: { x: 0, y: 0 } })).toEqual({ ok: true });
    expect([s.at("p3").x, s.at("p3").y]).toEqual([20, 10]);
    expect(s.now().constraints.filter((c) => c.kind === "distance").map((c) => (c as { value: Quantity }).value.value)).toEqual([20, 10]);
    expect(s.now().steps).toEqual(sketch().steps);
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("scales a circle with its radius dimension, and changes nothing for the factor 1", async () => {
    const s = await open();
    expect(await s.modify("scale", { ids: ["c1"], factor: 1.5, center: { x: 30, y: 0 } })).toEqual({ ok: true });
    expect(s.now().circles[0]!.radius).toBe(3);
    expect(s.now().constraints.find((c) => c.id === "d2")).toMatchObject({ value: { value: 3 } });
    expect(await s.modify("scale", { ids: ["c1"], factor: 1 })).toEqual({ ok: true });
    expect(s.store.canUndo).toBe(true);
  });

  it("a dimension with a formula refuses the scaling and is named", async () => {
    const data = sketch();
    (data.constraints.find((c) => c.id === "d1") as { value: Quantity }).value = { value: 5, unit: "mm", expression: "d0 / 2" };
    const s = await open(data);
    const before = s.store.getSnapshot();
    expect(await s.modify("scale", { ids: RECT, factor: 2 })).toMatchObject({ ok: false, code: "scaleFormula", params: { name: "d1" } });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("a dimension to a point that stays holds the scaling (moveBound)", async () => {
    const data = sketch({ constraints: [...sketch().constraints, dim("d3", 3, "distance", ["p1", "p5"], mm(30))] });
    const s = await open(data);
    expect(await s.modify("scale", { ids: ["c1"], factor: 2, center: { x: 30, y: 10 } })).toMatchObject({ ok: false, code: "moveBound", params: { name: "d3" } });
    // About p1 the distance to p1 grows with the circle's centre, so the dimension is scaled too.
    expect(await s.modify("scale", { ids: ["c1"], factor: 2, center: { x: 0, y: 0 } })).toEqual({ ok: true });
    expect(s.now().constraints.find((c) => c.id === "d3")).toMatchObject({ value: { value: 60 } });
  });

  it("refuses a factor that is not greater than 0", async () => {
    const s = await open();
    expect(await s.modify("scale", { ids: RECT, factor: 0 })).toMatchObject({ ok: false, code: "dimensionNotPositive" });
    expect(await s.modify("scale", { ids: RECT, factor: -2 })).toMatchObject({ ok: false, code: "dimensionNotPositive" });
  });

  it("scales the spacing of a pattern selected whole, and refuses a spacing with a formula", async () => {
    const s = await open();
    await s.editor.addShape("pattern", { kind: "rectangular", sources: ["c1"], count1: 3, spacing1: mm(20) });
    expect(await s.modify("scale", { ids: [s.now().patterns![0]!.id], factor: 2, center: { x: 30, y: 0 } })).toEqual({ ok: true });
    expect(s.now().patterns![0]).toMatchObject({ spacing1: { value: 40 } });
    expect(s.now().circles.find((c) => c.id === "c1")!.radius).toBe(4);
    // The copies of the circle lay their radius again with the source.
    const copy = s.now().patterns![0]!.instances[0]!.copies[0]!;
    expect(s.now().circles.find((c) => c.id === copy)!.radius).toBe(4);
    const data = await open();
    await data.editor.addShape("pattern", { kind: "rectangular", sources: ["c1"], count1: 2, spacing1: { value: 20, unit: "mm", expression: "d0 * 2" } });
    // The source alone is the whole pattern (every source is chosen), so its spacing has to follow too.
    expect(await data.modify("scale", { ids: ["c1"], factor: 2, center: { x: 30, y: 0 } })).toMatchObject({ ok: false, code: "scaleFormula" });
    expect(await data.modify("scale", { ids: [data.now().patterns![0]!.id], factor: 2, center: { x: 30, y: 0 } })).toMatchObject({ ok: false, code: "scaleFormula", params: { name: "patternSpacing1" } });
  });

  it("scales a text: the height times the factor and the outlines made again at that height", async () => {
    const s = await open();
    expect(await s.editor.addShape("text", { anchor: { x: 0, y: 20 }, text: "Hallo", font: "Geist", weight: 400, height: mm(10) })).toEqual({ ok: true });
    const old = s.now().texts![0]!;
    expect(await s.modify("scale", { ids: [old.id], factor: 2, center: { x: 0, y: 20 } })).toEqual({ ok: true });
    const now = s.now().texts![0]!;
    expect(now.height.value).toBe(20);
    expect(now.advance).toBeCloseTo(old.advance * 2, 3);
    const a = s.at(now.anchor);
    const e = s.at(now.direction);
    expect(Math.hypot(e.x - a.x, e.y - a.y)).toBeCloseTo(now.advance, 9);
    expect(now.contours[0]!.path.length).toBe(old.contours[0]!.path.length);
  });

  it("moves and copies a text with the same outlines", async () => {
    const s = await open();
    await s.editor.addShape("text", { anchor: { x: 0, y: 20 }, text: "Hi", font: "Geist", weight: 400, height: mm(10) });
    const old = s.now().texts![0]!;
    expect(await s.modify("copy", { ids: [old.id], dx: 0, dy: 30 })).toEqual({ ok: true });
    expect(s.now().texts![1]).toMatchObject({ text: "Hi", advance: old.advance, contours: old.contours });
    expect(await s.modify("move", { ids: [old.id], dx: 5, dy: 0, angle: 0 })).toEqual({ ok: true });
    expect(s.at(old.anchor).x).toBe(5);
  });
});
