// The curves a shape can put into a sketch through the draft (arc, ellipse, spline, conic, text, pattern, centre line, circle, a constraint
// with three references): the id letters, the one step per shape, that a list is created by its first element and never written empty,
// the dimensions of arcs and ellipses, and the line type. The shapes here are stand-ins brought in through the editor's deps (the real
// ones come with the tool packages); the engine is a stand-in that solves where the sketch is.
import { beforeEach, describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { Invalid, type ShapeDraft, type ShapeModule } from "../../../app/src/model/sketch-shape.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

const q = (value: number) => ({ value, unit: "mm" as const });

type Build = (draft: ShapeDraft, input: Record<string, unknown>) => void;
const shape = (id: string, step: ShapeModule["step"], build: Build): ShapeModule => ({ id, step, build }) as unknown as ShapeModule;

/** Three points the stand-in shapes build on. */
const threePoints = (d: ShapeDraft) => [d.newPoint(0, 0), d.newPoint(10, 0), d.newPoint(0, 10)] as const;

const shapes: Record<string, ShapeModule> = {
  arc: shape("arc", "arc", (d, i) => {
    const [c, s, e] = threePoints(d);
    d.arc(c, s, e, i);
  }),
  badArc: shape("badArc", "arc", (d) => {
    const c = d.newPoint(0, 0);
    d.arc(c, c, d.newPoint(1, 1));
  }),
  ellipse: shape("ellipse", "ellipse", (d) => {
    const [c, a, b] = threePoints(d);
    d.ellipse(c, a, b);
  }),
  spline: shape("spline", "spline", (d, i) => {
    const ps = [d.newPoint(0, 0), d.newPoint(5, 5), d.newPoint(10, 0)];
    d.spline({ degree: 2, poles: ps, knots: [0, 1], mults: [3, 3], ...(i.fit !== undefined ? { fit: i.fit as never } : {}) });
  }),
  conic: shape("conic", "conic", (d, i) => {
    const [s, a, e] = threePoints(d);
    d.conic(s, a, e, { value: i.rho as number });
  }),
  text: shape("text", "text", (d, i) => {
    const a = d.newPoint(0, 0);
    const b = i.same ? a : d.newPoint(10, 0);
    d.text({ text: "A", font: "Geist", weight: 400, height: q(5), anchor: a, direction: b, advance: 10, contours: [{ path: [0, 0, 0, 1, 1, 0, 1, 1, 1] }] });
  }),
  pattern: shape("pattern", "pattern", (d) => {
    const a = d.newPoint(0, 0);
    const b = d.newPoint(1, 0);
    const l = d.line(a, b);
    const copy = d.newPoint(0, 5);
    const copyEnd = d.newPoint(1, 5);
    const lc = d.line(copy, copyEnd);
    d.pattern({ kind: "rectangular", sources: [l], count1: 2, direction1: { value: 90, unit: "deg" }, spacing1: q(5), instances: [{ index: [1], copies: [lc] }] });
  }),
  centerline: shape("centerline", "centerline", (d, i) => {
    const a = d.newPoint(0, 0);
    d.line(a, d.newPoint(10, 0), i);
  }),
  circle: shape("circle", "circle", (d, i) => {
    d.circle(d.newPoint(0, 0), i.radius as number, { construction: true });
  }),
  symmetric: shape("symmetric", "constraint", (d, i) => {
    const a = d.newPoint(0, 0), b = d.newPoint(4, 0), m = d.line(d.newPoint(2, -5), d.newPoint(2, 5));
    d.constraint("symmetric", (i.refs as string[] | undefined) ?? [a, b, m]);
  }),
  onArc: shape("onArc", "point", (d, i) => {
    d.point({ x: 1, y: 1, onCurve: i.curve as string });
  }),
};

async function open() {
  const store = new DocumentStore(document({ points: [], lines: [], circles: [], constraints: [] }));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store, shapes: (id) => shapes[id] }, "f1", () => undefined);
  const sketch = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  const add = (id: string, input: Record<string, unknown> = {}) => (editor.addShape as (id: string, input: unknown) => ReturnType<typeof editor.addShape>)(id, input);
  return { store, editor, sketch, add };
}

let s: Awaited<ReturnType<typeof open>>;
beforeEach(async () => {
  s = await open();
});

const lists = (sk: SketchData) => ["arcs", "ellipses", "splines", "conics", "texts", "patterns"].filter((l) => l in sk);

describe("each curve gets the id letter of its kind and one step of the shape", () => {
  it.each([
    ["arc", "arcs", "r", "arc"],
    ["ellipse", "ellipses", "e", "ellipse"],
    ["spline", "splines", "n", "spline"],
    ["conic", "conics", "o", "conic"],
    ["text", "texts", "t", "text"],
    ["pattern", "patterns", "m", "pattern"],
  ] as const)("%s goes to %s with an id starting with %s and a step of kind %s, numbered 1", async (id, list, letter, kind) => {
    expect(await s.add(id, { rho: 0.5 })).toEqual({ ok: true });
    const sk = s.sketch();
    expect(lists(sk)).toEqual([list]);
    const element = (sk[list] as { id: string }[])[0]!;
    expect(element.id.startsWith(letter)).toBe(true);
    const step = sk.steps!.at(-1)!;
    expect(step.kind).toBe(kind);
    expect(step.number).toBe(1);
    expect(step.members).toContain(element.id);
    expect(sk.shapeCounts?.[kind]).toBe(1);
  });

  it("numbers the shapes of a kind one after the other and never reuses a number", async () => {
    await s.add("arc");
    await s.add("arc");
    expect(s.sketch().steps!.map((x) => x.number)).toEqual([1, 2]);
    await s.editor.remove([s.sketch().arcs![0]!.id]);
    await s.add("arc");
    expect(s.sketch().steps!.filter((x) => x.kind === "arc").map((x) => x.number)).toEqual([2, 3]);
  });

  it("writes only the lists that hold something: a sketch with a line and a circle gets none of them", async () => {
    await s.add("circle", { radius: 5 });
    await s.add("centerline");
    expect(lists(s.sketch())).toEqual([]);
    expect(s.sketch().circles).toHaveLength(1);
  });
});

describe("a list that became empty is gone", () => {
  it("deleting the last arc leaves no arcs key, so the sketch is written as if it never had one", async () => {
    await s.add("arc");
    expect("arcs" in s.sketch()).toBe(true);
    await s.editor.remove([s.sketch().arcs![0]!.id]);
    const sk = s.sketch();
    expect("arcs" in sk).toBe(false);
    expect(sk.points).toEqual([]);
    expect(sk.steps).toEqual([]);
  });

  it("deleting a point of the arc takes the arc, its other points and the constraints on it", async () => {
    await s.add("arc");
    const arc = s.sketch().arcs![0]!;
    await s.editor.addConstraint("fix", [arc.start]);
    expect(await s.editor.remove([arc.center])).toEqual({ ok: true });
    expect(s.sketch().arcs).toBeUndefined();
    expect(s.sketch().points).toEqual([]);
    expect(s.sketch().constraints).toEqual([]);
  });

  it("a command that removes a name the sketch does not have is the editor's business (it ignores unknown ids)", async () => {
    await s.add("arc");
    const before = s.sketch();
    expect(await s.editor.remove(["r999"])).toEqual({ ok: true });
    expect(s.sketch()).toBe(before);
  });
});

describe("the curve methods of the draft", () => {
  it("a control point spline has no fit list, not even an empty one", async () => {
    await s.add("spline", { fit: [] });
    expect("fit" in s.sketch().splines![0]!).toBe(false);
  });

  it("a fit point spline keeps its fit points", async () => {
    await s.add("spline", { fit: [{ point: "p1", knot: 0 }] });
    expect(s.sketch().splines![0]!.fit).toEqual([{ point: "p1", knot: 0 }]);
  });

  it("refuses an arc whose points are not three different ones", async () => {
    expect(await s.add("badArc")).toMatchObject({ ok: false, reason: "invalid", message: "An arc needs three different points: centre, start and end." });
    expect(s.sketch().points).toEqual([]);
  });

  it("refuses a conic whose fullness is not between 0 and 1, and a text with no baseline", async () => {
    for (const rho of [0, 1, -0.2, 1.5]) expect(await s.add("conic", { rho })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await s.add("conic", { rho: 0.3 })).toEqual({ ok: true });
    expect(await s.add("text", { same: true })).toMatchObject({ ok: false, reason: "invalid", message: "A text needs two different points for its baseline." });
  });

  it("a centre line is always a construction line, whatever is asked", async () => {
    await s.add("centerline", { role: "centerline" });
    await s.add("centerline", { role: "centerline", construction: false });
    for (const l of s.sketch().lines) expect(l).toMatchObject({ construction: true, role: "centerline" });
    await s.add("centerline", {});
    expect(s.sketch().lines.at(-1)).not.toHaveProperty("role");
  });

  it("a circle needs a positive radius", async () => {
    expect(await s.add("circle", { radius: 0 })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await s.add("circle", { radius: Number.NaN })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await s.add("circle", { radius: 3 })).toEqual({ ok: true });
    expect(s.sketch().circles[0]).toMatchObject({ radius: 3, construction: true });
  });
});

describe("constraints with up to three references", () => {
  it("takes three (symmetric: two points and the line they mirror about)", async () => {
    expect(await s.add("symmetric")).toEqual({ ok: true });
    const c = s.sketch().constraints.at(-1)!;
    expect(c).toMatchObject({ kind: "symmetric" });
    expect(c.refs).toHaveLength(3);
  });

  it("refuses none and four", async () => {
    expect(await s.add("symmetric", { refs: [] })).toMatchObject({ ok: false, reason: "invalid", message: "A symmetric constraint takes one to three references, got 0." });
    expect(await s.add("symmetric", { refs: ["p1", "p2", "p3", "p4"] })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("a constraint added by the editor may name an arc, an ellipse and the like; a text it may not", async () => {
    await s.add("arc");
    await s.add("ellipse");
    await s.add("text", {});
    const arc = s.sketch().arcs![0]!.id;
    const ellipse = s.sketch().ellipses![0]!.id;
    const text = s.sketch().texts![0]!;
    expect(await s.editor.addConstraint("concentric", [arc, ellipse])).toEqual({ ok: true });
    expect(await s.editor.addConstraint("fix", [text.id])).toMatchObject({ ok: false, reason: "invalid" });
    // Its points are references like any point.
    expect(await s.editor.addConstraint("fix", [text.anchor])).toEqual({ ok: true });
  });

  it("a point can be put on an arc but not on a text", async () => {
    await s.add("arc");
    await s.add("text", {});
    expect(await s.add("onArc", { curve: s.sketch().arcs![0]!.id })).toEqual({ ok: true });
    expect(s.sketch().constraints.at(-1)).toMatchObject({ kind: "pointOnCurve", refs: [expect.any(String), s.sketch().arcs![0]!.id] });
    expect(await s.add("onArc", { curve: s.sketch().texts![0]!.id })).toMatchObject({ ok: false, reason: "invalid", message: expect.stringContaining("a point can lie on") });
  });
});

describe("dimensions of arcs and ellipses", () => {
  it("an arc length, major radius, minor radius and an arc's radius are dimensions with a value greater than 0", async () => {
    await s.add("arc");
    await s.add("ellipse");
    const arc = s.sketch().arcs![0]!.id;
    const ellipse = s.sketch().ellipses![0]!.id;
    const label = { x: 3, y: 3 };
    for (const [kind, ref] of [["arcLength", arc], ["radius", arc], ["majorRadius", ellipse], ["minorRadius", ellipse]] as const) {
      expect([kind, await s.editor.addDimension(kind, [ref], q(7), label)]).toEqual([kind, { ok: true }]);
      expect([kind, (await s.editor.addDimension(kind, [ref], q(0), label)).ok]).toEqual([kind, false]);
    }
    expect(s.sketch().constraints.map((c) => c.kind)).toEqual(["arcLength", "radius", "majorRadius", "minorRadius"]);
  });

  it("an arc length is a length: an angle value is refused", async () => {
    await s.add("arc");
    const arc = s.sketch().arcs![0]!.id;
    expect(await s.editor.addDimension("arcLength", [arc], { value: 30, unit: "deg" }, { x: 0, y: 0 })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("the label of the dimension is stored relative to the arc, so it follows the arc", async () => {
    await s.add("arc");
    const arc = s.sketch().arcs![0]!.id;
    await s.editor.addDimension("arcLength", [arc], q(7), { x: 12, y: 12 });
    const d = s.sketch().constraints.at(-1)! as { label: { x: number; y: number } };
    // The arc has radius 10; half way along it and 4 mm outside it: (x 0.5, y 4) relative to it, not the absolute point.
    expect(d.label.x).toBeCloseTo(0.5 + (Math.atan2(12, 12) - Math.PI / 4) / (Math.PI / 2), 9);
    expect(d.label.y).toBeCloseTo(Math.hypot(12, 12) - 10, 9);
  });
});

describe("the line type of existing elements", () => {
  it("makes a line a construction line, a centre line, and back", async () => {
    await s.add("centerline", {});
    const id = s.sketch().lines[0]!.id;
    expect(await s.editor.setLineType([id], "construction")).toEqual({ ok: true });
    expect(s.sketch().lines[0]).toMatchObject({ construction: true });
    expect(s.sketch().lines[0]).not.toHaveProperty("role");
    expect(await s.editor.setLineType([id], "centerline")).toEqual({ ok: true });
    expect(s.sketch().lines[0]).toMatchObject({ construction: true, role: "centerline" });
    expect(await s.editor.setLineType([id], "normal")).toEqual({ ok: true });
    expect(s.sketch().lines[0]).toMatchObject({ construction: false });
    expect(s.sketch().lines[0]).not.toHaveProperty("role");
  });

  it("makes arcs, ellipses and splines construction elements (no centre line: that is a line only)", async () => {
    await s.add("arc");
    await s.add("ellipse");
    await s.add("spline", {});
    const ids = [s.sketch().arcs![0]!.id, s.sketch().ellipses![0]!.id, s.sketch().splines![0]!.id];
    expect(await s.editor.setLineType(ids, "construction")).toEqual({ ok: true });
    expect([s.sketch().arcs![0]!, s.sketch().ellipses![0]!, s.sketch().splines![0]!].map((c) => c.construction)).toEqual([true, true, true]);
    expect(await s.editor.setLineType(ids, "centerline")).toMatchObject({ ok: false, reason: "invalid", message: expect.stringContaining("centre line") });
  });

  it("refuses an id that has no line type, naming it, and changes nothing", async () => {
    await s.add("arc");
    const before = s.sketch();
    const outcome = await s.editor.setLineType([before.arcs![0]!.id, before.points[0]!.id], "construction");
    expect(outcome).toMatchObject({ ok: false, reason: "invalid", message: expect.stringContaining(`"${before.points[0]!.id}"`) });
    expect(s.sketch()).toBe(before);
  });

  it("makes no undo step, no sketch step and no number when nothing changes, and no sketch step when something does", async () => {
    await s.add("arc");
    const stepsBefore = s.sketch().steps!.length;
    expect(await s.editor.setLineType([s.sketch().arcs![0]!.id], "normal")).toEqual({ ok: true });
    expect(s.sketch().steps).toHaveLength(stepsBefore);
    await s.editor.setLineType([s.sketch().arcs![0]!.id], "construction");
    expect(s.sketch().steps).toHaveLength(stepsBefore);
  });

  it("refuses an empty list of ids", async () => {
    expect(await s.editor.setLineType([], "construction")).toMatchObject({ ok: false, reason: "invalid" });
  });
});

describe("the view of the editor", () => {
  it("carries every kind of curve with its state, and the empty lists for a sketch without them", async () => {
    expect(s.editor.getView()).toMatchObject({ arcs: [], ellipses: [], splines: [], conics: [], texts: [], patterns: [] });
    await s.add("arc");
    await s.add("conic", { rho: 0.5 });
    const view = s.editor.getView();
    expect(view.arcs).toHaveLength(1);
    expect(view.arcs[0]).toMatchObject({ id: s.sketch().arcs![0]!.id, state: "under" });
    expect(view.conics).toHaveLength(1);
    expect(view.lines).toEqual([]);
  });

  it("joins the shapes of a Form through their curves: an arc whose end is a point of a line", async () => {
    await s.add("arc");
    await s.editor.addConstraint("coincident", [s.sketch().arcs![0]!.start, s.sketch().arcs![0]!.end]);
    // One shape: no Form. A second arc tied to the first by a point makes a group of two shapes.
    await s.add("arc");
    const [a, b] = s.sketch().arcs!;
    await s.editor.addConstraint("coincident", [a!.end, b!.start]);
    expect(s.sketch().forms).toEqual([{ number: 1, shapes: expect.any(Array) }]);
    expect(s.sketch().forms![0]!.shapes).toHaveLength(2);
  });
});

describe("the invalid input of a shape is the editor's invalid outcome", () => {
  it("passes the message of Invalid on and leaves the sketch alone", async () => {
    const before = s.sketch();
    const bad = shape("bad", "arc", () => {
      throw new Invalid("No such arc.");
    });
    const editor = await SketchEditorImpl.open({ link: solveLink(), store: s.store, shapes: () => bad }, "f1", () => undefined);
    expect(await (editor.addShape as (id: string, input: unknown) => ReturnType<typeof editor.addShape>)("bad", {})).toEqual({ ok: false, reason: "invalid", message: "No such arc." });
    expect(s.sketch()).toBe(before);
  });
});
