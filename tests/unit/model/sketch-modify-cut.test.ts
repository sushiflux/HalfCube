// The modules trim, extend and break (model/sketch-modify/{trim,extend,break}.ts) on the real editor with the solve stand-in (no engine; the engine test
// is sketch-modify-cut-engine.test.ts): which pieces stay is handed over by hand, the rules of what happens to the rest are curve-rewrite.ts (tested
// there table by table), so this file checks what the modules add: their refusals with codes, the step, one undo step, the marks of the cut ends of
// splines, a formula that stands in the way, and the commands.
import { describe, expect, it } from "vitest";
import { object } from "../../../app/src/commands/params.ts";
import { cutInput, cutParams } from "../../../app/src/model/cut-input.ts";
import type { CurvePieceSpec, PieceEnd } from "../../../app/src/model/curve-rewrite.ts";
import { documentScope } from "../../../app/src/document/expression-bindings.ts";
import { parseValueInput } from "../../../app/src/document/expression-input.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import { modifyModule } from "../../../app/src/model/sketch-modify-registry.ts";
import { chordKnots, fitMults, interpolateNatural } from "../../../app/src/model/spline-math.ts";
import { mm, openWith, type Opened } from "./copy-fixture.ts";

const cut = (t: number, boundary?: string, point?: string): PieceEnd => ({ at: "cut", t, ...(boundary !== undefined ? { boundary } : {}), ...(point !== undefined ? { point } : {}) });
const START: PieceEnd = { at: "start" };
const END: PieceEnd = { at: "end" };
const piece = (from: PieceEnd, to: PieceEnd): CurvePieceSpec => ({ from, to });

/** A line l1 from (0,0) to (20,0) and l2 across it at x = 10 (from (10,-10) to (10,10)). */
const crossing = (): SketchData => ({
  points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 20, y: 0 }, { id: "p3", x: 10, y: -10 }, { id: "p4", x: 10, y: 10 }],
  lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }, { id: "l2", p1: "p3", p2: "p4", construction: false }],
  circles: [],
  constraints: [{ id: "k1", kind: "horizontal", refs: ["l1"] }],
});

const modify = (s: Opened, id: "trim" | "extend" | "break", input: Record<string, unknown>) => (s.editor as unknown as { modify(id: string, input: unknown): Promise<unknown> }).modify(id, input);

describe("trim", () => {
  it("a line: its end goes to the cut, held on the other line; the step is Trim 1; one undo step takes it back", async () => {
    const s = await openWith(crossing());
    const before = s.store.getSnapshot();
    expect(await modify(s, "trim", { curve: "l1", pieces: [piece(START, cut(0.5, "l2"))] })).toEqual({ ok: true });
    const sk = s.now();
    const l1 = sk.lines.find((l) => l.id === "l1")!;
    expect(l1.p1).toBe("p1");
    expect(sk.points.find((p) => p.id === l1.p2)).toMatchObject({ x: 10, y: 0 });
    expect(sk.points.some((p) => p.id === "p2")).toBe(false);
    expect(sk.constraints.some((c) => c.kind === "pointOnCurve" && c.refs[0] === l1.p2 && c.refs[1] === "l2")).toBe(true);
    expect(sk.constraints.some((c) => c.id === "k1")).toBe(true);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "trim", number: 1 });
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("the piece in the middle goes: two lines are left, the second a new curve", async () => {
    const s = await openWith({ ...crossing(), points: [...crossing().points, { id: "p5", x: 5, y: -10 }, { id: "p6", x: 5, y: 10 }], lines: [...crossing().lines, { id: "l3", p1: "p5", p2: "p6", construction: false }] });
    expect(await modify(s, "trim", { curve: "l1", pieces: [piece(START, cut(0.25, "l3")), piece(cut(0.5, "l2"), END)] })).toEqual({ ok: true });
    expect(s.now().lines.map((l) => l.id).filter((id) => id !== "l2" && id !== "l3")).toHaveLength(2);
  });

  it("the whole curve as the one piece that stays is no trim", async () => {
    const s = await openWith(crossing());
    const before = s.store.getSnapshot();
    expect(await modify(s, "trim", { curve: "l1", pieces: [piece(START, END)] })).toMatchObject({ ok: false, reason: "invalid", code: "trimNoCut" });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("a circle cut at two places: the half that stays is an arc that keeps the radius dimension", async () => {
    const s = await openWith({
      points: [{ id: "o", x: 0, y: 0 }, { id: "a", x: -15, y: 0 }, { id: "b", x: 15, y: 0 }],
      lines: [{ id: "l1", p1: "a", p2: "b", construction: false }],
      circles: [{ id: "c1", center: "o", radius: 10, construction: false }],
      constraints: [{ id: "d1", kind: "radius", refs: ["c1"], number: 0, value: mm(10), driving: true, label: { x: 1, y: 0 } }],
    });
    expect(await modify(s, "trim", { curve: "c1", pieces: [piece(cut(Math.PI, "l1"), cut(0, "l1"))] })).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.circles).toEqual([]);
    expect(sk.arcs).toHaveLength(1);
    expect(sk.constraints.find((c) => c.id === "d1")).toMatchObject({ refs: [sk.arcs![0]!.id] });
  });

  it("is refused with its code: a text, projected geometry, a copy of a pattern, a conic whose fullness is a formula", async () => {
    const sketch: SketchData = {
      ...crossing(),
      points: [...crossing().points, { id: "p5", x: 0, y: 20 }, { id: "p6", x: 20, y: 20 }, { id: "p7", x: 10, y: 30 }],
      lines: [...crossing().lines, { id: "l3", p1: "p5", p2: "p6", construction: false }],
      conics: [{ id: "o1", start: "p5", apex: "p7", end: "p6", rho: { value: 0.4, expression: "d9" }, construction: false }],
      texts: [{ id: "t1", text: "A", font: "Geist", weight: 400, height: mm(5), anchor: "p1", direction: "p2", advance: 3, contours: [], construction: false }],
      patterns: [{ id: "m1", kind: "rectangular", sources: ["l1"], count1: 2, direction1: { value: 0, unit: "deg" }, spacing1: mm(30), instances: [{ index: [1], copies: ["l3"] }] }],
    };
    const s = await openWith(sketch);
    const before = s.store.getSnapshot();
    const cases: [string, string][] = [
      ["t1", "modifyText"],
      ["@edge:1", "modifyProjected"],
      ["l3", "modifyPatternCopy"],
      ["o1", "conicRhoFormula"],
    ];
    for (const [curve, code] of cases) {
      expect(await modify(s, "trim", { curve, pieces: [piece(START, cut(0.5))] })).toMatchObject({ ok: false, reason: "invalid", code });
    }
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("a dimension that formulas use and the trim would remove: refused by name (modifyFormulaInUse; the draft knows the formulas), nothing is committed", async () => {
    const sketch: SketchData = {
      ...crossing(),
      points: [...crossing().points, { id: "p5", x: 0, y: 20 }, { id: "p6", x: 8, y: 20 }],
      lines: [...crossing().lines, { id: "l3", p1: "p5", p2: "p6", construction: false }],
      constraints: [
        ...crossing().constraints,
        { id: "d1", kind: "distance", refs: ["p1", "p2"], number: 0, value: mm(20), driving: true, label: { x: 5, y: 1 } },
        { id: "d2", kind: "distance", refs: ["p5", "p6"], number: 1, value: mm(8), driving: true, label: { x: 4, y: 21 } },
      ],
    };
    const s = await openWith(sketch);
    const typed = parseValueInput("d0 / 2", { kind: "length", sign: "positive", scope: documentScope(s.store.getSnapshot()), settings: s.store.getSnapshot().settings });
    if (!typed.ok) throw new Error("the formula does not read");
    expect(await s.editor.setDimension("d2", typed.value)).toEqual({ ok: true });
    const before = s.store.getSnapshot();
    expect(await modify(s, "trim", { curve: "l1", pieces: [piece(START, cut(0.5, "l2"))] })).toMatchObject({ ok: false, reason: "invalid", code: "modifyFormulaInUse", params: { name: "d0" } });
    expect(s.store.getSnapshot()).toBe(before);
  });
});

describe("break", () => {
  it("a line becomes two lines that stay collinear; the step is Break 1", async () => {
    const s = await openWith(crossing());
    expect(await modify(s, "break", { curve: "l1", pieces: [piece(START, cut(0.5, "l2")), piece(cut(0.5, "l2"), END)] })).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.lines.filter((l) => l.id !== "l2")).toHaveLength(2);
    expect(sk.constraints.some((c) => c.kind === "collinear")).toBe(true);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "break", number: 1 });
  });

  it("a circle broken at two places: two arcs round one centre", async () => {
    const s = await openWith({
      points: [{ id: "o", x: 0, y: 0 }, { id: "a", x: 0, y: -15 }, { id: "b", x: 0, y: 15 }],
      lines: [{ id: "l1", p1: "a", p2: "b", construction: false }],
      circles: [{ id: "c1", center: "o", radius: 10, construction: false }],
      constraints: [],
    });
    expect(await modify(s, "break", { curve: "c1", pieces: [piece(cut(-Math.PI / 2, "l1"), cut(Math.PI / 2, "l1")), piece(cut(Math.PI / 2, "l1"), cut(-Math.PI / 2, "l1"))], keep: 0 })).toEqual({ ok: true });
    expect(s.now().circles).toEqual([]);
    expect(s.now().arcs).toHaveLength(2);
    expect(s.now().arcs!.every((a) => a.center === "o")).toBe(true);
  });

  it("one piece is no break", async () => {
    const s = await openWith(crossing());
    expect(await modify(s, "break", { curve: "l1", pieces: [piece(START, END)] })).toMatchObject({ ok: false, reason: "invalid", code: "breakNoCut" });
  });

  it("a text and a copy of a pattern are refused first", async () => {
    const s = await openWith({ ...crossing(), texts: [{ id: "t1", text: "A", font: "Geist", weight: 400, height: mm(5), anchor: "p1", direction: "p2", advance: 3, contours: [], construction: false }] });
    expect(await modify(s, "break", { curve: "t1", pieces: [piece(START, cut(0.5)), piece(cut(0.5), END)] })).toMatchObject({ code: "modifyText" });
  });
});

describe("extend", () => {
  /** l1 from (0,0) to (5,0) and a vertical line l2 at x = 12. */
  const gap = (): SketchData => ({
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 5, y: 0 }, { id: "p3", x: 12, y: -10 }, { id: "p4", x: 12, y: 10 }],
    lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }, { id: "l2", p1: "p3", p2: "p4", construction: false }],
    circles: [],
    constraints: [{ id: "k1", kind: "horizontal", refs: ["l1"] }, { id: "d1", kind: "distance", refs: ["p1", "p2"], number: 0, value: mm(5), driving: true, label: { x: 2, y: 1 } }],
  });

  it("the end goes on to the cut, held on the line it meets, and the length dimension falls; the step is Extend 1", async () => {
    const s = await openWith(gap());
    expect(await modify(s, "extend", { curve: "l1", pieces: [piece(START, cut(12 / 5, "l2"))] })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const sk = s.now();
    const l1 = sk.lines.find((l) => l.id === "l1")!;
    expect(sk.points.find((p) => p.id === l1.p2)).toMatchObject({ x: 12, y: 0 });
    expect(sk.constraints.some((c) => c.kind === "pointOnCurve" && c.refs[0] === l1.p2 && c.refs[1] === "l2")).toBe(true);
    expect(sk.constraints.some((c) => c.id === "d1")).toBe(false);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "extend", number: 1 });
  });

  it("the start can be lengthened too", async () => {
    const s = await openWith({ ...gap(), points: [{ id: "p1", x: 8, y: 0 }, { id: "p2", x: 11, y: 0 }, { id: "p3", x: 0, y: -10 }, { id: "p4", x: 0, y: 10 }] });
    expect(await modify(s, "extend", { curve: "l1", pieces: [piece(cut(-8 / 3, "l2"), END)] })).toMatchObject({ ok: true, notes: [{ kind: "dropped" }] });
    const l1 = s.now().lines.find((l) => l.id === "l1")!;
    expect(s.now().points.find((p) => p.id === l1.p1)).toMatchObject({ x: 0, y: 0 });
  });

  it("is refused with its code when the piece does not go beyond the curve, or the curve has no end that goes on", async () => {
    const s = await openWith({ ...gap(), points: [...gap().points, { id: "o", x: 30, y: 0 }], circles: [{ id: "c1", center: "o", radius: 3, construction: false }] });
    const before = s.store.getSnapshot();
    expect(await modify(s, "extend", { curve: "l1", pieces: [piece(START, cut(0.5, "l2"))] })).toMatchObject({ ok: false, code: "extendNoHit" });
    expect(await modify(s, "extend", { curve: "l1", pieces: [piece(START, cut(2)), piece(cut(2), END)] })).toMatchObject({ ok: false, code: "extendNoHit" });
    expect(await modify(s, "extend", { curve: "c1", pieces: [piece(cut(0), cut(1))] })).toMatchObject({ ok: false, code: "extendNoHit" });
    expect(s.store.getSnapshot()).toBe(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The cut ends of splines

/** A fit point spline n1 through a wave (poles = fit points + 2) and a vertical line l9 at x = 18. */
function waveSketch(): { sketch: SketchData; knots: number[] } {
  const fit = [{ x: 0, y: 0 }, { x: 10, y: 8 }, { x: 20, y: -4 }, { x: 30, y: 6 }, { x: 40, y: 0 }];
  const knots = chordKnots(fit);
  const poles = interpolateNatural(fit, knots);
  const fitIds = fit.map((_, i) => `f${i}`);
  const poleIds = poles.map((_, i) => (i === 0 ? "f0" : i === poles.length - 1 ? "f4" : `i${i}`));
  return {
    knots,
    sketch: {
      points: [
        ...fit.map((p, i) => ({ id: fitIds[i]!, x: p.x, y: p.y })),
        ...poles.flatMap((p, i) => (i === 0 || i === poles.length - 1 ? [] : [{ id: `i${i}`, x: p.x, y: p.y }])),
        { id: "c", x: 18, y: -20 },
        { id: "d", x: 18, y: 20 },
      ],
      lines: [{ id: "l9", p1: "c", p2: "d", construction: false }],
      circles: [],
      splines: [{ id: "n1", degree: 3, poles: poleIds, knots, mults: fitMults(5), fit: fitIds.map((point, knot) => ({ point, knot })), construction: false }],
      constraints: [],
    },
  };
}

describe("the cut ends of a spline are marked cut, the others keep what they had", () => {
  const spline = (s: Opened, id: string) => s.now().splines!.find((n) => n.id === id)!;

  it("trimmed: the cut end is cut, the old end stays natural", async () => {
    const { sketch, knots } = waveSketch();
    const s = await openWith(sketch);
    const t = (knots[1]! + knots[2]!) / 2;
    expect(await modify(s, "trim", { curve: "n1", pieces: [piece(cut(t, "l9"), END)] })).toEqual({ ok: true });
    const n = spline(s, "n1");
    expect(n.startTangent).toBe("cut");
    expect(n.endTangent).toBeUndefined();
    expect(n.poles.length).toBe(n.knots.length + 2);
  });

  it("trimmed at the other end: the end is cut, the start stays natural", async () => {
    const { sketch, knots } = waveSketch();
    const s = await openWith(sketch);
    const t = (knots[2]! + knots[3]!) / 2;
    expect(await modify(s, "trim", { curve: "n1", pieces: [piece(START, cut(t, "l9"))] })).toEqual({ ok: true });
    expect(spline(s, "n1")).toMatchObject({ endTangent: "cut" });
    expect(spline(s, "n1").startTangent).toBeUndefined();
  });

  it("broken: the two pieces are cut where they meet and natural at their own ends", async () => {
    const { sketch, knots } = waveSketch();
    const s = await openWith(sketch);
    const t = (knots[1]! + knots[2]!) / 2;
    expect(await modify(s, "break", { curve: "n1", pieces: [piece(START, cut(t, "l9")), piece(cut(t, "l9"), END)] })).toEqual({ ok: true });
    const [a, b] = s.now().splines!;
    expect([a!.startTangent, a!.endTangent]).toEqual([undefined, "cut"]);
    expect([b!.startTangent, b!.endTangent]).toEqual(["cut", undefined]);
  });

  it("an end that a tangent holds stays free, and goes natural again when the tangent goes; a cut end does not", async () => {
    const { sketch, knots } = waveSketch();
    const t = (knots[1]! + knots[2]!) / 2;
    sketch.lines.push({ id: "l8", p1: "f4", p2: "d", construction: false });
    sketch.constraints.push({ id: "k5", kind: "tangent", refs: ["n1", "l8"] });
    const s = await openWith(sketch);
    expect(await modify(s, "trim", { curve: "n1", pieces: [piece(cut(t, "l9"), END)] })).toEqual({ ok: true });
    expect(spline(s, "n1")).toMatchObject({ startTangent: "cut", endTangent: "free" });
    expect((await s.editor.remove(["k5"])).ok).toBe(true);
    expect(spline(s, "n1").endTangent).toBeUndefined();
    expect(spline(s, "n1").startTangent).toBe("cut");
  });

  it("a control point spline has no marks", async () => {
    const s = await openWith({
      points: [0, 1, 2, 3, 4].map((i) => ({ id: `q${i}`, x: i * 10, y: i % 2 === 0 ? 0 : 10 })).concat([{ id: "c", x: 15, y: -20 }, { id: "d", x: 15, y: 20 }]),
      lines: [{ id: "l9", p1: "c", p2: "d", construction: false }],
      circles: [],
      splines: [{ id: "n1", degree: 3, poles: ["q0", "q1", "q2", "q3", "q4"], knots: [0, 1, 2], mults: [4, 1, 4], construction: false }],
      constraints: [],
    });
    expect(await modify(s, "trim", { curve: "n1", pieces: [piece(START, cut(1.5, "l9"))] })).toEqual({ ok: true });
    expect(spline(s, "n1").startTangent).toBeUndefined();
    expect(spline(s, "n1").endTangent).toBeUndefined();
  });
});

describe("the commands", () => {
  const word = (id: "trim" | "extend" | "break") => modifyModule(id)!;

  it("every module offers one, with the parameters curve, pieces and keep", () => {
    for (const id of ["trim", "extend", "break"] as const) {
      const m = word(id);
      expect(m.command).toBeDefined();
      const schema = m.command!.params.schema as { properties: Record<string, unknown>; required: string[] };
      expect(Object.keys(schema.properties)).toEqual(["curve", "pieces", "keep"]);
      expect(schema.required).toEqual(["curve", "pieces"]);
    }
  });

  it("reads the pieces: a cut needs its parameter", () => {
    const params = object(cutParams);
    const ok = params.parse({ curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "cut", t: 0.5, boundary: "l2" } }], keep: 0 }, { settings: { lengthUnit: "mm" } }, "");
    expect(ok).toMatchObject({ ok: true });
    if (!ok.ok) return;
    expect(cutInput(ok.value)).toEqual({ curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "cut", t: 0.5, boundary: "l2" } }], keep: 0 });
    const bad = params.parse({ curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "cut" } }] }, { settings: { lengthUnit: "mm" } }, "");
    // The text is read (the field t is optional in the schema); the missing parameter is found when the input is made.
    expect(bad.ok).toBe(true);
    expect(() => cutInput((bad as Extract<typeof bad, { ok: true }>).value)).toThrow(/needs its parameter t/);
  });

  it("the command trims a line through the editor like the tool does", async () => {
    const s = await openWith(crossing());
    const command = word("trim").command!;
    const parsed = object(cutParams).parse({ curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "cut", t: 0.5, boundary: "l2" } }] }, { settings: { lengthUnit: "mm" } }, "");
    if (!parsed.ok) throw new Error("the parameters do not read");
    expect(await modify(s, "trim", command.input(parsed.value, { settings: { lengthUnit: "mm" } }) as unknown as Record<string, unknown>)).toEqual({ ok: true });
    expect(s.now().steps!.at(-1)).toMatchObject({ kind: "trim" });
  });
});
