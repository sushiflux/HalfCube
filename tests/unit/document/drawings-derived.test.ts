// What sections, details, the parts list and several sheets add to a drawing, for a document that has one of everything: every id is claimed and renumbered, every
// reference to the model follows it and the places of the bodies, a drawing without them is stored as it was, and taking a view off the sheet takes along what was made
// from it.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { settleDrawingPlaces } from "../../../app/src/document/drawing-places.ts";
import { anchorsOfDrawing, bodyRefsOfDrawing, bodyRefsOfSheet, drawingReferenceCount, drawingsOf, emptySheet, plainSheet, referenceCount, targetOfSheet } from "../../../app/src/document/drawings.ts";
import { addOccurrence } from "../../../app/src/document/occurrences.ts";
import { renumberDocument, replaceIds } from "../../../app/src/document/renumber.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import type { Drawing, DrawingBodyRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { withoutView } from "../../../app/src/model/drawing-edit.ts";
import { DRAWING_CASES, drawingBase, drawingDocument } from "../../fixtures/engine/drawing-cases.ts";

const full = (): HalfCubeDocument => drawingDocument(DRAWING_CASES.find((c) => c.name === "one of everything a section, a parts list and several sheets have")!);
const drawing = (doc: HalfCubeDocument): Drawing => drawingsOf(doc)[0]!;

/** Every value of a field called id inside a drawing. */
function idsIn(value: unknown): string[] {
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, v]) => (key === "id" && typeof v === "string" ? [v] : idsIn(v)));
}

describe("the document", () => {
  it("has one of everything", () => {
    const d = drawing(full()), sheet = d.sheets[0]!;
    expect(sheet.views.map((v) => v.kind)).toEqual(["top", "front", "left", "pictorial", "section", "detail", "detail"]);
    expect([sheet.dimensions.at(-1)!.kind, sheet.balloons?.length, sheet.callouts?.map((c) => c.spot.kind), d.parts?.length, d.whole?.length]).toEqual(["angle", 1, ["edge", "cut"], 3, 3]);
    expect(d.sheets.map((s) => [s.list, targetOfSheet(d, s).kind])).toEqual([[undefined, "component"], [true, "component"], [undefined, "body"]]);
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

  it("goes through the stored text unchanged, and a drawing without any of it is stored as before", () => {
    const text = serializeDocument(full());
    expect(serializeDocument(JSON.parse(text) as HalfCubeDocument)).toBe(text);
    expect(serializeDocument(drawingBase())).not.toMatch(/"(whole|parts|leftOut|balloons|callouts|list|letter|cut|circle|shorten)"/);
  });

  it("counts every reference once, also those the lines and circles hang on", () => {
    const d = drawing(full()), sheet = d.sheets[0]!;
    expect(anchorsOfDrawing(d).filter((a) => a.kind !== "extent").length).toBeGreaterThan(2);
    const { balloons: _balloons, callouts: _callouts, ...plain } = sheet, { whole: _whole, leftOut: _leftOut, ...rest } = d;
    const without: Drawing = { ...rest, sheets: [{ ...plain, views: sheet.views.map(({ cut: _cut, circle: _circle, ...v }) => v) }, ...d.sheets.slice(1)] };
    // One hold of the line, one of a circle, a number, two notes, three bodies that are never cut and one the parts list leaves out.
    expect(drawingReferenceCount(d) - drawingReferenceCount(without)).toBe(1 + 1 + 1 + 2 + 3 + 1);
    expect(d.sheets.reduce((n, s) => n + referenceCount(s), 0)).toBe(drawingReferenceCount(d) - 4);
  });
});

describe("renumbering", () => {
  it("gives every id and every reference its new number, and leaves letters, names and texts alone", () => {
    const was = drawing(full()), now = drawing(renumberDocument(full(), { mark: "q", top: "root" }));
    expect(idsIn(now)).toEqual(idsIn(was).map((id) => `zq${id.slice(1)}`));
    expect(bodyRefsOfDrawing(now).map((r) => [r.body, r.path ?? []])).toEqual(bodyRefsOfDrawing(was).map((r) => [`bq${r.body.slice(1)}`, (r.path ?? []).map((i) => `iq${i.slice(1)}`)]));
    const [a, b] = [was.sheets[0]!, now.sheets[0]!];
    expect(b.views.map((v) => [v.from, v.letter])).toEqual(a.views.map((v) => [v.from && `zq${v.from.slice(1)}`, v.letter]));
    expect(b.views[4]!.cut!.legs[0]!.hold!.anchor).toEqual({ kind: "edge", at: { body: "bq1", path: ["iq1"] }, edge: "fq1:end:cq1" });
    expect(b.balloons![0]).toMatchObject({ view: "zq35", part: "zq60" });
    expect(b.callouts!.map((c) => c.spot)).toMatchObject([{ edge: "fq5:end:lq1" }, { face: "fq5:end" }]);
    expect(b.callouts!.map((c) => c.text)).toEqual(a.callouts!.map((c) => c.text));
    expect(now.parts!.map((p) => [p.number, p.name, p.bodies])).toEqual([[1, undefined, ["bq5"]], [4, "Dübel", ["bq1", "bq4"]], [2, undefined, ["bq99"]]]);
    expect(now.sheets.slice(1).map((s) => [s.name, s.target])).toEqual([["Stückliste", undefined], [undefined, { kind: "body", body: "bq1" }]]);
    expect(documentProblems(renumberDocument(full(), { mark: "q", top: "root" }))).toEqual([]);
  });

  it("a body that gets another number takes its row, its number and its sheet along", () => {
    const d = drawing(replaceIds(full(), (id) => (id === "b1" ? "b900" : undefined)));
    expect(JSON.stringify(d)).not.toContain('"b1"');
    expect([d.parts![1]!.bodies, d.sheets[2]!.target]).toEqual([["b900", "b4"], { kind: "body", body: "b900" }]);
  });
});

describe("the places of the bodies", () => {
  it("lines, circles, numbers and notes stay at the place they named, and a body that is never cut is whole at every place", () => {
    const at = (body: string, ...path: string[]): DrawingBodyRef => ({ body, ...(path.length ? { path } : {}) });
    const hold = { anchor: { kind: "edge" as const, at: at("b2"), edge: "e" }, u: 0, v: 0 };
    const view = { shown: [], omitted: [], sight: [] };
    const sheet = {
      ...emptySheet("z2"),
      views: [
        { ...view, id: "z3", kind: "top" as const },
        { ...view, id: "z4", kind: "section" as const, from: "z3", letter: "A", cut: { along: { u: 1, v: 0 }, legs: [{ at: 1, hold }] } },
        { ...view, id: "z5", kind: "detail" as const, from: "z3", letter: "Z", circle: { u: 0, v: 0, radius: 1, hold }, scale: { paper: 2, model: 1 } },
      ],
      balloons: [{ id: "z6", view: "z3", part: "z8", at: at("b2"), place: { side: "above" as const, offset: 1, shift: 0 } }],
      callouts: [{ id: "z7", view: "z3", spot: { kind: "edge" as const, at: at("b2"), edge: "e" }, share: 0, text: "x", to: { x: 0, y: 0 } }],
    };
    const component = (id: string, body: string) => ({ id, name: id, bodies: [{ id: body, name: body, createdBy: "f1", visible: true }] });
    const before: HalfCubeDocument = {
      ...createEmptyDocument({ rootName: "Teil", documentId: "doc" }),
      format: 11,
      nextId: 20,
      components: [component("root", "b1"), component("c2", "b2")],
      drawings: [{ id: "z1", name: "Blatt", target: { kind: "component", component: "root" }, way: "base", sheets: [sheet, { ...emptySheet("z9"), target: { kind: "component", component: "c2" } }], whole: [at("b2")], parts: [{ id: "z8", number: 1, bodies: ["b2"], count: 1 }] }],
    };
    let n = 0;
    const placed = addOccurrence(before, { component: "c2", in: "root", placement: { move: [0, 200, 0], turn: [0, 0, 0, 1] } }, () => `i${++n + 100}`);
    if (!placed.ok) throw new Error("refused");
    const now = drawing(settleDrawingPlaces(placed.doc, before));
    const [first, second] = placed.doc.occurrences!.map((o) => o.id);
    expect(bodyRefsOfSheet(now.sheets[0]!)).toEqual([1, 2, 3, 4].map(() => at("b2", first!)));
    expect(now.whole).toEqual([at("b2", first!), at("b2", second!)]);
    expect(now.parts).toEqual(drawing(before).parts);
  });
});

describe("taking a view off the sheet", () => {
  const left = (id: string) => withoutView(drawing(full()).sheets[0]!, id);

  it("takes along what was made from it, with its dimensions, numbers and notes", () => {
    const sheet = left("z32");
    expect(sheet.views.map((v) => v.id)).toEqual(["z33", "z34", "z35", "z51"]);
    expect(sheet.dimensions.every((d) => sheet.views.some((v) => v.id === d.view))).toBe(true);
    expect([sheet.balloons?.length, "callouts" in sheet]).toEqual([1, false]);
    expect(left("z50").views.map((v) => v.id)).toEqual(["z32", "z33", "z34", "z35", "z51"]);
    expect(left("z51").views).toHaveLength(6);
    expect("balloons" in left("z35")).toBe(false);
  });

  it("leaves a sheet the document takes, whichever view it was", () => {
    const doc = full(), d = drawing(doc);
    expect(d.sheets[0]!.views.flatMap(({ id }) => documentProblems({ ...doc, drawings: [{ ...d, sheets: [left(id), ...d.sheets.slice(1)] }, ...doc.drawings!.slice(1)] }).map((problem) => `${id}: ${problem}`))).toEqual([]);
  });
});

it("the plain part of a sheet has no section, no detail and none of their dimensions", () => {
  const sheet = drawing(full()).sheets[0]!, plain = plainSheet({ ...sheet, dimensions: sheet.dimensions.map((d, i) => (i === 0 ? { ...d, view: "z50" } : d)) });
  expect(plain.views.map((v) => v.id)).toEqual(["z32", "z33", "z34", "z35"]);
  expect(plain.dimensions.every((d) => d.view !== "z50")).toBe(true);
  expect(plainSheet(drawing(drawingBase()).sheets[0]!)).toEqual(drawing(drawingBase()).sheets[0]);
});
