// What dimensions, views, sheets and the title block can say of themselves beyond the plain sheet, for a document that has one of everything: every id is claimed and
// renumbered, references follow it and the places of the bodies, pictures are files of the document, and a drawing without any of it is stored as it was.
import { describe, expect, it } from "vitest";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { settleDrawingPlaces } from "../../../app/src/document/drawing-places.ts";
import { anchorsOfView, bodyRefsOfDrawing, bodyRefsOfSheet, drawingPicturesOf, drawingsOf, emptySheet, holdsOfView, isDerivedKind, plainSheet, referenceCount, withDrawingPictures } from "../../../app/src/document/drawings.ts";
import { addOccurrence } from "../../../app/src/document/occurrences.ts";
import { linesMeet, outlineIssue } from "../../../app/src/document/outline.ts";
import { renumberDocument, replaceIds } from "../../../app/src/document/renumber.ts";
import type { Drawing, DrawingBodyRef, DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { planInsertProject, projectToInsert } from "../../../app/src/files/insert-project.ts";
import { withoutPlaceholders, withPlaceholders } from "../../../app/src/files/mesh-placeholder.ts";
import { meshesNamedBy, namersOf } from "../../../app/src/model/meshes.ts";
import { withoutView } from "../../../app/src/model/drawing-edit.ts";
import { DRAWING_CASES, drawingBase, drawingDocument } from "../../fixtures/engine/drawing-cases.ts";
import { linkedDocument } from "../../fixtures/links/linked-document.ts";

const full = (): HalfCubeDocument => drawingDocument(DRAWING_CASES.find((c) => c.name === "one of everything views, dimensions and sheets can say of themselves")!);
const drawing = (doc: HalfCubeDocument): Drawing => drawingsOf(doc)[0]!;
const sheetOf = (doc: HalfCubeDocument): DrawingSheet => drawing(doc).sheets[0]!;

function idsIn(value: unknown): string[] {
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, v]) => (key === "id" && typeof v === "string" ? [v] : idsIn(v)));
}

describe("the document", () => {
  it("keeps the format 11, and a drawing without any of it is stored as before", () => {
    expect(withCurrentFormat(full()).format).toBe(11);
    const text = serializeDocument(full());
    expect(serializeDocument(JSON.parse(text) as HalfCubeDocument)).toBe(text);
    expect(serializeDocument(drawingBase())).not.toMatch(
      /"(size|zones|centres|shapes|pictures|symbols|revisions|decimals|exact|tolerance":\{|full|wasAngle|wasHole|half|brokenOut|keep|facing|explode|noThreads|number|revision|mass|general)"/,
    );
  });

  it("claims every id: none can stand anywhere else in the document", () => {
    const ids = idsIn(drawing(full()));
    expect(new Set(ids).size).toBe(ids.length);
    const free = ids.filter((id) => {
      const doc = full(), own = drawing(doc).id;
      return !documentProblems({ ...doc, drawings: [{ ...drawing(doc), id: own === id ? "z31" : id }, ...doc.drawings!.slice(1)] }).join().includes("already used elsewhere");
    });
    expect(free).toEqual([]);
  });

  it("counts every reference, those of centre lines, symbols, faces that are looked at, outlines and parts without a line too", () => {
    const sheet = sheetOf(full()), { centres: _centres, symbols: _symbols, ...rest } = sheet;
    const bare = { ...rest, views: sheet.views.map(({ brokenOut: _brokenOut, facing: _facing, explode: _explode, cut: _cut, ...v }) => v) };
    // The extent at the end of a centre line counts once, like every extent of all bodies.
    expect(referenceCount(sheet) - referenceCount(bare)).toBe(3 + 4 + 1 + 2 + 1 + 1);
    const top = sheet.views.find((v) => v.brokenOut)!, slanted = sheet.views.find((v) => v.kind === "auxiliary")!;
    expect([holdsOfView(top).length, anchorsOfView(top).map((a) => a.kind), anchorsOfView(slanted).map((a) => a.kind)]).toEqual([1, ["edge", "vertex"], ["face"]]);
  });
});

describe("renumbering", () => {
  it("gives every id and every reference its new number, and leaves letters, classes, days and texts alone", () => {
    const was = drawing(full()), after = renumberDocument(full(), { mark: "q", top: "root" }), now = drawing(after);
    expect(documentProblems(after)).toEqual([]);
    expect(idsIn(now)).toEqual(idsIn(was).map((id) => `zq${id.slice(1)}`));
    expect(bodyRefsOfDrawing(now).map((r) => [r.body, r.path ?? []])).toEqual(bodyRefsOfDrawing(was).map((r) => [`bq${r.body.slice(1)}`, (r.path ?? []).map((i) => `iq${i.slice(1)}`)]));
    const [a, b] = [was.sheets[0]!, now.sheets[0]!];
    expect([now.revisions, b.title, b.shapes!.map(({ id: _id, ...s }) => s), b.pictures!.map(({ id: _id, ...p }) => p)]).toEqual([was.revisions, a.title, a.shapes!.map(({ id: _id, ...s }) => s), a.pictures!.map(({ id: _id, ...p }) => p)]);
    expect(b.dimensions.map((d) => [d.tolerance, d.decimals, d.exact, d.full, d.wasAngle])).toEqual(a.dimensions.map((d) => [d.tolerance, d.decimals, d.exact, d.full, d.wasAngle]));
    expect(b.views[0]!.brokenOut![0]!.depthHold).toEqual({ kind: "vertex", at: { body: "bq1", path: ["iq1"] }, vertex: "fq1:end:pq1" });
    const slanted = b.views.find((v) => v.kind === "auxiliary")!;
    expect([slanted.from, slanted.letter, slanted.facing!.face.face, slanted.facing!.last]).toEqual(["zq33", "C", "fq1:side:lq2", a.views.find((v) => v.kind === "auxiliary")!.facing!.last]);
    expect(b.centres!.map((c) => c.view)).toEqual(["zq32", "zq32"]);
    expect(b.symbols).toMatchObject([
      { view: "zq32", spot: { edge: "fq5:end:lq1" }, datums: ["A", "B"] },
      { letter: "A" },
      { spot: { face: "fq4:side" }, parameter: "Ra" },
      { spot: { face: "fq5:end" }, text: "geschliffen" },
    ]);
  });

  it("a body that gets another number takes all of it along", () => {
    expect(JSON.stringify(drawing(replaceIds(full(), (id) => (id === "b1" ? "b900" : undefined))))).not.toContain('"b1"');
  });

  it("texts that look like ids stay what they are", () => {
    const doc = full(), sheet = sheetOf(doc);
    Object.assign(sheet.dimensions[0]!.tolerance!, { code: "b5", partner: "H7" });
    Object.assign(sheet.title, { number: "z30" });
    Object.assign(drawing(doc).revisions![0]!, { mark: "b5", text: "i1", date: "b5", name: "z31" });
    Object.assign(sheet.symbols![3]!, { text: "b5" });
    expect(documentProblems(doc)).toEqual([]);
    const now = drawing(renumberDocument(doc, { mark: "q", top: "root" }));
    expect([now.revisions, now.sheets[0]!.title, now.sheets[0]!.dimensions[0]!.tolerance]).toEqual([drawing(doc).revisions, sheet.title, sheet.dimensions[0]!.tolerance]);
    expect(now.sheets[0]!.symbols![3]).toMatchObject({ text: "b5" });
  });
});

describe("the places of the bodies", () => {
  it("everything that names a body stays at the place it named when the part gets a second one", () => {
    const at = (body: string, ...path: string[]): DrawingBodyRef => ({ body, ...(path.length ? { path } : {}) });
    const edge = { kind: "edge" as const, at: at("b2"), edge: "e" }, hold = { anchor: edge, u: 0, v: 0 }, view = { shown: [], omitted: [], sight: [] };
    const outline = [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 0, v: 1 }];
    const sheet: DrawingSheet = {
      ...emptySheet("z2"),
      views: [
        { ...view, id: "z3", kind: "top", brokenOut: [{ outline, hold, depth: 0, depthHold: edge }] },
        { ...view, id: "z4", kind: "section", from: "z3", letter: "A", cut: { along: { u: 1, v: 0 }, legs: [{ at: 1 }], half: { at: 0, hold, keep: "after" } } },
        { ...view, id: "z5", kind: "auxiliary", from: "z3", letter: "B", facing: { face: { kind: "face", at: at("b2"), face: "f" }, last: { x: 0, y: 0, z: 1 } } },
        { ...view, id: "z6", kind: "pictorial", explode: { amount: 1, noGuide: [at("b2")] } },
      ],
      centres: [{ id: "z7", view: "z3", a: edge, b: edge }],
      symbols: [{ id: "z8", kind: "datum", view: "z3", spot: { kind: "edge", at: at("b2"), edge: "e" }, share: 0, to: { x: 0, y: 0 }, letter: "A" }],
    };
    const component = (id: string, body: string) => ({ id, name: id, bodies: [{ id: body, name: body, createdBy: "f1", visible: true }] });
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
    expect(bodyRefsOfSheet(sheet)).toHaveLength(8);
    expect(bodyRefsOfSheet(now)).toEqual(bodyRefsOfSheet(sheet).map(() => at("b2", first)));
    expect(JSON.stringify(now)).not.toContain('{"body":"b2"}');
  });
});

describe("taking a view off the sheet", () => {
  it("takes along what was made from it, also a detail of an auxiliary view, with its centre lines and symbols", () => {
    const left = withoutView(sheetOf(full()), "z33");
    expect(left.views.map((v) => v.id)).toEqual(["z32", "z34", "z35", "z80"]);
    expect([left.centres?.length, left.symbols?.length, left.shapes?.length, left.pictures?.length]).toEqual([2, 4, 3, 1]);
    const bare = withoutView(sheetOf(full()), "z32");
    expect(["centres" in bare, "symbols" in bare, "shapes" in bare]).toEqual([false, false, true]);
  });

  it("leaves a sheet the document takes, whichever view it was", () => {
    const doc = full(), d = drawing(doc);
    expect(d.sheets[0]!.views.flatMap(({ id }) => documentProblems({ ...doc, drawings: [{ ...d, sheets: [withoutView(d.sheets[0]!, id)] }, ...doc.drawings!.slice(1)] }).map((p) => `${id}: ${p}`))).toEqual([]);
  });

  it("an auxiliary view belongs to the views that are taken from others", () => {
    expect(isDerivedKind("auxiliary")).toBe(true);
    expect(plainSheet(sheetOf(full())).views.map((v) => v.kind)).toEqual(["top", "front", "left", "pictorial"]);
  });
});

describe("the pictures", () => {
  it("are files of the document like the logo, each once, and named by the drawing", () => {
    const doc = full(), [logo, picture] = drawingPicturesOf(doc);
    expect(meshesNamedBy(doc)).toEqual([{ checksum: logo!.checksum, format: "png" }, { checksum: picture!.checksum, format: "jpeg" }]);
    expect(namersOf(doc, new Set([picture!.checksum]))).toEqual({ steps: [], appearances: ["Halter für Tisch"], surroundings: null });
    const sheet = sheetOf(doc);
    Object.assign(sheet.pictures![0]!, { picture: logo });
    expect(drawingPicturesOf(doc)).toEqual([logo]);
  });

  it("one that is lost leaves a backup that can be read, and the sheet without it", async () => {
    const doc = full(), [logo, picture] = drawingPicturesOf(doc);
    const written = await withPlaceholders(doc, new Set([picture!.checksum]));
    expect(documentProblems(written.doc)).toEqual([]);
    expect(sheetOf(written.doc).pictures![0]).toMatchObject({ id: "z89", width: 60, made: "2026-12-28" });
    const read = withoutPlaceholders(written.doc, [...written.files].map(([checksum, bytes]) => ({ checksum, bytes })));
    expect(read.lostSurfaces).toEqual(["Halter für Tisch"]);
    const { pictures: _pictures, ...rest } = sheetOf(doc);
    expect(sheetOf(read.doc)).toEqual(rest);
    expect(drawingPicturesOf(read.doc)).toEqual([logo]);
    expect(documentProblems(read.doc)).toEqual([]);
  });

  it("nothing changes when no picture does", () => {
    const doc = full();
    expect(withDrawingPictures(doc, (p) => p)).toBe(doc);
  });
});

describe("other files", () => {
  it("a file that is put in leaves its drawings behind, and those of the document stay", () => {
    const plan = planInsertProject(full(), projectToInsert(full()), { name: "Neu", parent: "root" });
    if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
    expect(plan.doc.drawings).toEqual(full().drawings);
    expect(documentProblems(plan.doc)).toEqual([]);
  });

  it("a linked part can be drawn with it", () => {
    const { doc } = linkedDocument(), body = doc.components.find((c) => c.id === doc.links![0]!.component)!.bodies[0]!.id;
    const at = { body }, none = { shown: [], omitted: [], sight: [] };
    const sheet: DrawingSheet = {
      ...emptySheet("z901"),
      views: [
        { ...none, id: "z902", kind: "front" },
        { ...none, id: "z903", kind: "auxiliary", from: "z902", letter: "A", facing: { face: { kind: "face", at, face: "f1:end" }, last: { x: 0, y: 0, z: 1 } } },
      ],
      centres: [{ id: "z904", view: "z902", a: { kind: "face", at, face: "f1:side" } }],
    };
    const drawn = withCurrentFormat({ ...doc, drawings: [{ id: "z900", name: "Bein", target: { kind: "body", body }, way: "base", sheets: [sheet] }] });
    expect(documentProblems(drawn)).toEqual([]);
  });
});

describe("outlines", () => {
  const points = (...list: [number, number][]) => list.map(([u, v]) => ({ u, v }));

  it("are sound whichever way they run and wherever they begin", () => {
    const star = points([0, 0], [10, 0], [6, 4], [10, 10], [5, 6], [0, 10]);
    for (let i = 0; i < star.length; i++) {
      const turned = [...star.slice(i), ...star.slice(0, i)];
      expect([outlineIssue(turned), outlineIssue(turned.toReversed())]).toEqual([null, null]);
    }
    // A corner on a straight side is no fault.
    expect(outlineIssue(points([0, 0], [5, 0], [10, 0], [0, 10]))).toBeNull();
  });

  it("cross, touch themselves, run back or enclose nothing", () => {
    expect(outlineIssue(points([0, 0], [10, 10], [10, 0], [0, 10]))).toBe("crosses");
    expect(outlineIssue(points([0, 0], [10, 0], [10, 10], [5, 0], [0, 10]))).toBe("crosses");
    expect(outlineIssue(points([0, 0], [10, 0], [5, 0], [5, 5]))).toBe("crosses");
    expect(outlineIssue(points([0, 0], [5, 5], [9, 9]))).toBe("flat");
    expect(outlineIssue(points([1, 1], [1, 1], [1, 1]))).toBe("flat");
  });

  it("two lines meet in a crossing, at an end and along each other", () => {
    const [a, b, c, d] = points([0, 0], [10, 0], [5, -5], [5, 5]) as [{ u: number; v: number }, { u: number; v: number }, { u: number; v: number }, { u: number; v: number }];
    expect(linesMeet(a, b, c, d)).toBe(true);
    expect(linesMeet(a, b, { u: 5, v: 0 }, d)).toBe(true);
    expect(linesMeet(a, b, { u: 8, v: 0 }, { u: 20, v: 0 })).toBe(true);
    expect(linesMeet(a, b, { u: 11, v: 0 }, { u: 20, v: 0 })).toBe(false);
    expect(linesMeet(a, b, { u: 5, v: 1 }, d)).toBe(false);
  });
});
