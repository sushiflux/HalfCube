// Filled views, coordinates and tables of holes, pitch circles, bent cutting lines and signs of the table of changes in the document: every id is claimed and renumbered,
// every reference is counted and follows the places of the bodies, and a drawing without any of it is stored as it was.
import { describe, expect, it } from "vitest";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { drawingsOverToCopy, settleDrawingPlaces } from "../../../app/src/document/drawing-places.ts";
import { anchorsOfHoleTable, anchorsOfView, bendIssue, bodyRefsOfDrawing, bodyRefsOfSheet, drawingsOf, emptySheet, holdsOfView, referenceCount, thingKey } from "../../../app/src/document/drawings.ts";
import { addOccurrence } from "../../../app/src/document/occurrences.ts";
import { renumberDocument, replaceIds } from "../../../app/src/document/renumber.ts";
import type { Drawing, DrawingBodyRef, DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { DRAWING_CASES, drawingBase, drawingDocument } from "../../fixtures/engine/drawing-cases.ts";
import { linkedDocument } from "../../fixtures/links/linked-document.ts";

const full = (): HalfCubeDocument => drawingDocument(DRAWING_CASES.find((c) => c.name === "one of everything that is filled, bent, counted and changed")!);
const drawing = (doc: HalfCubeDocument): Drawing => drawingsOf(doc)[0]!;
const sheetOf = (doc: HalfCubeDocument): DrawingSheet => drawing(doc).sheets[0]!;
const idsIn = (value: unknown): string[] =>
  value === null || typeof value !== "object" ? [] : Object.entries(value).flatMap(([key, v]) => (key === "id" && typeof v === "string" ? [v] : idsIn(v)));

describe("the document", () => {
  it("keeps the format 11, and a drawing without any of it is stored as before", () => {
    expect(documentProblems(full())).toEqual([]);
    expect(withCurrentFormat(full()).format).toBe(11);
    const text = serializeDocument(full());
    expect(serializeDocument(JSON.parse(text) as HalfCubeDocument)).toBe(text);
    expect(serializeDocument(drawingBase())).not.toMatch(/"(shaded|ordinate|arm|bend|holeTables|revisionMarks)"/);
  });

  it("claims every id: none can stand anywhere else in the document", () => {
    const ids = idsIn(drawing(full()));
    expect(ids).toEqual(expect.arrayContaining(["z85", "z87", "z88", "z89"]));
    expect(new Set(ids).size).toBe(ids.length);
    const free = ids.filter((id) => {
      const doc = full(), own = drawing(doc).id;
      return !documentProblems({ ...doc, drawings: [{ ...drawing(doc), id: own === id ? "z31" : id }, ...doc.drawings!.slice(1)] }).join().includes("already used elsewhere");
    });
    expect(free).toEqual([]);
  });

  it("counts every reference of a pitch circle, a table of holes and a bend", () => {
    const sheet = sheetOf(full()), { centres, holeTables, ...rest } = sheet;
    const bare = { ...rest, views: sheet.views.map(({ cut: _cut, ...v }) => v) };
    expect(referenceCount(sheet) - referenceCount(bare)).toBe(4 + 4 + 2);
    const bent = sheet.views.find((v) => v.cut)!;
    expect(holdsOfView(bent)).toEqual([bent.cut!.bend!.hold, bent.cut!.bend!.toHold]);
    expect(anchorsOfView(bent).map((a) => a.kind)).toEqual(["edge", "edge"]);
    expect(anchorsOfHoleTable(holeTables![0]!).map((a) => a.kind)).toEqual(["edge", "vertex", "edge", "face"]);
    expect(centres![0]!.more).toHaveLength(3);
  });

  it("a linked part can be drawn with it", () => {
    const { doc } = linkedDocument(), body = doc.components.find((c) => c.id === doc.links![0]!.component)!.bodies[0]!.id;
    const edge = (name: string) => ({ kind: "edge" as const, at: { body }, edge: name }), none = { shown: [], omitted: [], sight: [] };
    const sheet: DrawingSheet = {
      ...emptySheet("z901"),
      views: [{ ...none, id: "z902", kind: "top" }, { ...none, id: "z903", kind: "section", from: "z902", letter: "A", cut: { along: { u: 1, v: 0 }, legs: [{ at: 0 }], bend: { at: 0, to: { u: 5, v: 5 }, toHold: { anchor: edge("a"), u: 0, v: 0 } } } }],
      centres: [{ id: "z904", view: "z902", a: edge("a"), more: [edge("b"), edge("c")] }],
      holeTables: [{ id: "z905", view: "z902", originX: edge("d"), holes: [{ number: 1, at: edge("a"), was: { x: 1, y: 2 } }], place: { x: 20, y: 20 } }],
      revisionMarks: [{ id: "z906", revision: "z907", view: "z902", at: { x: 1, y: 1 } }],
    };
    const drawn: Drawing = { id: "z900", name: "Teil", target: { kind: "component", component: "root" }, way: "base", sheets: [sheet], revisions: [{ id: "z907", mark: "A", text: "" }] };
    expect(documentProblems(withCurrentFormat({ ...doc, drawings: [drawn], nextId: 1000 }))).toEqual([]);
  });
});

describe("a bend", () => {
  const cut = { along: { u: 0, v: 1 }, legs: [{ at: -4 }] };
  it("turns off from the point of the first part, to either side", () => {
    // To the left of a line that runs up lies the left: the line stands at u = 4.
    expect(bendIssue(cut, { at: 10, to: { u: 4, v: 30 } })).toBe("straight");
    expect(bendIssue(cut, { at: 10, to: { u: 4, v: -30 } })).toBe("straight");
    expect(bendIssue(cut, { at: 10, to: { u: 4, v: 10 } })).toBe("near");
    expect([bendIssue(cut, { at: 10, to: { u: 9, v: 10 } }), bendIssue(cut, { at: 10, to: { u: -9, v: 10 } })]).toEqual([null, null]);
  });

  it("numbers that are none are no bend", () => {
    expect(bendIssue(cut, { at: Number.NaN, to: { u: 4, v: 30 } })).toBe("near");
    expect(bendIssue(cut, { at: 0, to: { u: Number.POSITIVE_INFINITY, v: 30 } })).toBe("straight");
  });
});

describe("one hole twice", () => {
  it("is found whichever side is named and whether an empty way is written or not", () => {
    const face = { kind: "face" as const, at: { body: "b1" }, face: "f1:side" };
    expect(thingKey({ ...face, side: "low" })).toBe(thingKey({ ...face, at: { body: "b1", path: [] } }));
    expect(thingKey({ ...face, at: { body: "b1", path: ["i1"] } })).not.toBe(thingKey(face));
    expect(thingKey({ kind: "edge", at: { body: "b1" }, edge: "f1:side" })).not.toBe(thingKey(face));
  });
});

describe("renumbering", () => {
  it("gives every id and every reference its new number, also the row of a sign", () => {
    const was = drawing(full()), after = renumberDocument(full(), { mark: "q", top: "root" }), now = drawing(after), sheet = now.sheets[0]!;
    expect(documentProblems(after)).toEqual([]);
    expect(idsIn(now)).toEqual(idsIn(was).map((id) => `zq${id.slice(1)}`));
    expect(bodyRefsOfDrawing(now).map((r) => [r.body, r.path ?? []])).toEqual(bodyRefsOfDrawing(was).map((r) => [`bq${r.body.slice(1)}`, (r.path ?? []).map((i) => `iq${i.slice(1)}`)]));
    expect(sheet.revisionMarks!.map((m) => [m.revision, m.view])).toEqual([["zq88", "zq50"], ["zq88", undefined]]);
    expect(sheet.holeTables![0]).toMatchObject({ view: "zq32", originY: { vertex: "fq1:end:pq1" }, holes: [{ number: 1, at: { edge: "fq1:end:cq1" } }, { number: 4 }] });
    expect(sheet.views.find((v) => v.cut)!.cut!.bend!.toHold!.anchor).toMatchObject({ edge: "fq1:end:cq2" });
    expect(now.revisions!.map((r) => [r.mark, r.text])).toEqual(was.revisions!.map((r) => [r.mark, r.text]));
  });

  it("the word of a state in the title block is a text, and a body that gets another number takes all of it along", () => {
    const doc = drawingBase();
    Object.assign(sheetOf(doc).title, { revision: "z30" });
    expect(sheetOf(renumberDocument(doc, { mark: "q", top: "root" })).title.revision).toBe("z30");
    expect(JSON.stringify(drawing(replaceIds(full(), (id) => (id === "b1" ? "b900" : undefined))))).not.toContain('"b1"');
  });
});

describe("the places of the bodies", () => {
  const at = (body: string, ...path: string[]): DrawingBodyRef => ({ body, ...(path.length ? { path } : {}) });
  const edge = (name: string) => ({ kind: "edge" as const, at: at("b2"), edge: name });
  const hold = (name: string) => ({ anchor: edge(name), u: 0, v: 0 }), view = { shown: [], omitted: [], sight: [] };
  const sheet: DrawingSheet = {
    ...emptySheet("z2"),
    views: [
      { ...view, id: "z3", kind: "top" },
      { ...view, id: "z4", kind: "section", from: "z3", letter: "A", cut: { along: { u: 1, v: 0 }, legs: [{ at: 1 }], bend: { at: 0, hold: hold("a"), to: { u: 9, v: 9 }, toHold: hold("b") } } },
    ],
    centres: [{ id: "z7", view: "z3", a: edge("a"), more: [edge("b"), edge("c")] }],
    holeTables: [{ id: "z8", view: "z3", originX: edge("d"), originY: edge("e"), holes: [{ number: 1, at: edge("a"), was: { x: 0, y: 0 } }], place: { x: 0, y: 0 } }],
  };

  it("everything that names a body stays at the place it named when the part gets a second one", () => {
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

  it("everything that names a body goes over to an independent copy, and the drawing keeps its ids", () => {
    const was = drawing(full()), twin = drawing(renumberDocument(full(), { mark: "q", top: "root" }));
    const now = drawingsOverToCopy(was, twin, "i3").sheets[0]!;
    expect(now.views.find((v) => v.cut)!.cut!.bend).toMatchObject({ to: { u: 40, v: 30 }, hold: { u: 1, v: 2, anchor: { at: { body: "bq1", path: ["i3", "iq2"] }, edge: "fq1:end:cq1" } } });
    expect(now.centres![0]!.more!.map((a) => (a.kind === "extent" ? [] : a.at.path))).toEqual([["i3", "iq2"], ["i3", "iq2"], ["i1"]]);
    expect(now.holeTables![0]).toMatchObject({ id: "z85", originX: { edge: "fq1:end:lq1" }, originY: { vertex: "f1:end:p1" } });
    expect(now.revisionMarks).toEqual(was.sheets[0]!.revisionMarks);
  });
});
