// Sketches on the sheets of a drawing in the document: a drawing without one is stored as it was, their ids are claimed and renumbered, what they are tied to is counted and
// follows the places of the bodies, and what the editor keeps for itself is not stored.
import { describe, expect, it } from "vitest";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { settleDrawingPlaces } from "../../../app/src/document/drawing-places.ts";
import { centreOfRef, isSheetConstraintKind, projectedOfRefs, sheetSketchProblems, storedSketch } from "../../../app/src/document/drawing-sketch.ts";
import { anchorsOfSheet, bodyRefsOfSheet, drawingsOf, emptySheet, referenceCount } from "../../../app/src/document/drawings.ts";
import { addOccurrence } from "../../../app/src/document/occurrences.ts";
import { renumberDocument, replaceIds } from "../../../app/src/document/renumber.ts";
import type { DrawingSheet, DrawingSheetSketch, HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { withoutView } from "../../../app/src/model/drawing-edit.ts";
import { DRAWING_CASES, drawingBase, drawingDocument } from "../../fixtures/engine/drawing-cases.ts";
import { linkedDocument } from "../../fixtures/links/linked-document.ts";

const full = (): HalfCubeDocument => drawingDocument(DRAWING_CASES.find((c) => c.name === "one of everything a sketch on a sheet can say")!);
const sheetOf = (doc: HalfCubeDocument): DrawingSheet => drawingsOf(doc)[0]!.sheets[0]!;
const sketchesOf = (doc: HalfCubeDocument): DrawingSheetSketch[] => sheetOf(doc).sketches!;

describe("the document", () => {
  it("keeps the format 11, and a drawing without a sketch is stored as before", () => {
    expect(documentProblems(full())).toEqual([]);
    expect(withCurrentFormat(full()).format).toBe(11);
    const text = serializeDocument(full());
    expect(serializeDocument(JSON.parse(text) as HalfCubeDocument)).toBe(text);
    const plain = serializeDocument(drawingBase());
    expect(plain).not.toContain('"sketches"');
    // Taking the sketches away again leaves the very same bytes.
    const doc = full(), { sketches: _sketches, ...sheet } = sheetOf(doc);
    doc.drawings![0]!.sheets[0] = sheet;
    expect(serializeDocument(doc)).toBe(plain);
  });

  it("counts what the sketches are tied to with the references of the sheet", () => {
    const sheet = sheetOf(full()), { sketches, ...bare } = sheet;
    expect(referenceCount(sheet) - referenceCount(bare)).toBe(5);
    expect(anchorsOfSheet(sheet).slice(-5)).toEqual(sketches![1]!.refs!.map((r) => r.anchor));
  });

  it("the parts of two sketches can have the same ids, also those of the model", () => {
    const [paper, onView] = sketchesOf(full());
    expect(paper!.sketch.points[0]!.id).toBe(onView!.sketch.points[0]!.id);
  });

  it("a view takes the sketches on it along when it is deleted, and leaves those on the paper", () => {
    const sheet = sheetOf(full()), left = withoutView(sheet, "z33");
    expect(left.sketches!.map((x) => x.id)).toEqual(["z90"]);
    expect(withoutView({ ...sheet, sketches: [sheet.sketches![1]!] }, "z33")).not.toHaveProperty("sketches");
  });

  it("a linked part can be drawn with one", () => {
    const { doc } = linkedDocument(), body = doc.components.find((c) => c.id === doc.links![0]!.component)!.bodies[0]!.id;
    const [, onView] = sketchesOf(full());
    const tied = { ...onView!, id: "z903", view: "z902", refs: onView!.refs!.map((r) => ({ ...r, anchor: { ...r.anchor, at: { body } } })) };
    const sheet: DrawingSheet = { ...emptySheet("z901"), views: [{ id: "z902", kind: "top", shown: [], omitted: [], sight: [] }], sketches: [tied] };
    const drawn = { id: "z900", name: "Teil", target: { kind: "component" as const, component: "root" }, way: "base" as const, sheets: [sheet] };
    expect(documentProblems(withCurrentFormat({ ...doc, drawings: [drawn], nextId: 1000 }))).toEqual([]);
  });
});

describe("renumbering", () => {
  it("gives the sketch, its view, its parts and what it is tied to new names that still belong together", () => {
    const after = renumberDocument(full(), { mark: "q", top: "root" }), [paper, onView] = sketchesOf(after);
    expect(documentProblems(after)).toEqual([]);
    expect([paper!.id, onView!.id, onView!.view]).toEqual(["zq90", "zq91", "zq33"]);
    expect(onView!.sketch.lines[0]).toEqual({ id: "lq1", p1: "pq1", p2: "pq2", construction: false });
    expect(onView!.sketch.arcs![0]).toEqual({ id: "aq1", center: "pq4", start: "pq5", end: "pq6", construction: false });
    expect(onView!.refs!.map((r) => r.id)).toEqual(["@edge:rq1", "@vertex:rq2", "@edge:rq3", "@edge:rq4", "@edge:rq5"]);
    expect(onView!.sketch.constraints.map((c) => c.refs)).toEqual([["pq1", "@vertex:rq2"], ["lq1", "@edge:rq1"], ["cq1", "@edge:rq3"], ["aq1", "@edge:rq4"], ["pq4", "@center:rq5"], ["cq1", "@edge:rq1"]]);
    expect(onView!.refs![0]!.anchor).toEqual({ kind: "edge", at: { body: "bq1", path: ["iq1"] }, edge: "fq1:end:lq1" });
    expect(onView!.refs![0]!.was).toEqual(sketchesOf(full())[1]!.refs![0]!.was);
    expect(paper!.sketch.constraints[4]!.refs).toEqual(["pq1", "@origin"]);
    // Joined twice, the names get longer and still fit.
    expect(documentProblems(renumberDocument(after, { mark: "qa", top: "root" }))).toEqual([]);
  });

  it("a body that gets another number takes what the sketch is tied to along", () => {
    const after = replaceIds(full(), (id) => (id === "b1" ? "b900" : undefined));
    expect(JSON.stringify(sketchesOf(after))).not.toContain('"b1"');
    expect(sketchesOf(after)[1]!.refs![0]!.anchor.at.body).toBe("b900");
  });
});

describe("the places of the bodies", () => {
  it("what a sketch is tied to stays at the place it named when the part gets a second one", () => {
    const component = (id: string, body: string) => ({ id, name: id, bodies: [{ id: body, name: body, createdBy: "f1", visible: true }] });
    const [paper, onView] = sketchesOf(full());
    const tied = { ...onView!, view: "z3", refs: onView!.refs!.map((r) => ({ ...r, anchor: { ...r.anchor, at: { body: "b2" } } })) };
    const sheet: DrawingSheet = { ...emptySheet("z2"), views: [{ id: "z3", kind: "top", shown: [], omitted: [], sight: [] }], sketches: [paper!, tied] };
    const before: HalfCubeDocument = {
      ...createEmptyDocument({ rootName: "Teil", documentId: "doc" }),
      format: 11,
      nextId: 20,
      components: [component("root", "b1"), component("c2", "b2")],
      drawings: [{ id: "z1", name: "Blatt", target: { kind: "component", component: "root" }, way: "base", sheets: [sheet] }],
    };
    let n = 0;
    const placed = addOccurrence(before, { component: "c2", in: "root", placement: { move: [0, 200, 0], turn: [0, 0, 0, 1] } }, () => `i${++n + 100}`);
    if (!placed.ok) throw new Error("refused");
    const now = sheetOf(settleDrawingPlaces(placed.doc, before)), first = placed.doc.occurrences![0]!.id;
    expect(bodyRefsOfSheet(now)).toEqual(tied.refs.map(() => ({ body: "b2", path: [first] })));
    expect(now.sketches![0]).toBe(paper);
  });
});

describe("what is stored", () => {
  const [paper] = sketchesOf(full());
  it("leaves out the record of the editor and nothing else", () => {
    const open: SketchData = {
      ...paper!.sketch,
      forms: [],
      shapeCounts: { line: 1 },
      steps: [{ id: "s1", kind: "line", members: ["l1"], number: 1 }],
      constraints: paper!.sketch.constraints.map((c, i) => ("value" in c ? { ...c, number: i } : c)),
    };
    expect(sheetSketchProblems({ ...paper!, sketch: open }, "x").length).toBeGreaterThan(0);
    expect(storedSketch(open)).toEqual(paper!.sketch);
    expect(storedSketch({ ...open, arcs: [] })).not.toHaveProperty("arcs");
  });

  it("does not hide what a sheet cannot have", () => {
    const ellipse = { id: "e1", center: "p1", majorEnd: "p2", minorEnd: "p4", construction: false };
    const constraints = paper!.sketch.constraints.map((c) => ("value" in c ? { ...c, value: { ...c.value, expression: "1 + 1" } } : c));
    expect(sheetSketchProblems({ ...paper!, sketch: storedSketch({ ...paper!.sketch, ellipses: [ellipse] }) }, "x").join()).toContain("ellipses");
    expect(sheetSketchProblems({ ...paper!, sketch: storedSketch({ ...paper!.sketch, constraints }) }, "x").join()).toContain("formula");
  });
});

describe("what a sketch is tied to, as fixed geometry", () => {
  it("gives a corner as a point, an edge as its curve, and the ends of an edge names no constraint can have", () => {
    const { points, lines, circles, arcs } = projectedOfRefs(sketchesOf(full())[1]!.refs!);
    expect(lines).toEqual([{ id: "@edge:r1", p1: "@vertex:edge:r1:a", p2: "@vertex:edge:r1:b" }]);
    expect(circles.map((c) => [c.id, c.center, c.radius])).toEqual([["@edge:r3", "@center:r3", 3], ["@edge:r5", "@center:r5", 4]]);
    expect(arcs).toEqual([{ id: "@edge:r4", center: centreOfRef("@edge:r4"), start: "@vertex:edge:r4:a", end: "@vertex:edge:r4:b", radius: 10 }]);
    expect(points.find((p) => p.id === "@vertex:r2")).toEqual({ id: "@vertex:r2", x: 0, y: 0 });
    expect(new Set(points.map((p) => p.id)).size).toBe(points.length);
  });

  it("knows which kinds of constraints a sheet has", () => {
    expect((["coincident", "tangent", "distance", "angle"] as const).every(isSheetConstraintKind)).toBe(true);
    expect((["curvature", "polygon", "offset", "arcLength", "majorRadius"] as const).some(isSheetConstraintKind)).toBe(false);
  });
});
