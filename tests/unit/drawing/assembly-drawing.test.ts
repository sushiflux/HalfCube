// The drawing of an assembly from one click to the PDF of all its sheets, on the corner of a cabinet with two dowels: the stand-in engine answers with the stored views
// and sections of the real one.
import { describe, expect, it, vi } from "vitest";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { Drawing, DrawingSheet } from "../../../app/src/document/types.ts";
import { sheetNotices } from "../../../app/src/screens/main/drawing/drawing-words.ts";
import { dxfOfView } from "../../../app/src/drawing/dxf/view.ts";
import { writeSheetPdf } from "../../../app/src/drawing/pdf/write.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { okResult, undoDepth } from "../commands/helpers.ts";
import { readDxf } from "./dxf-reader.ts";
import { drawingModel, commandError } from "./fake-drawing-engine.ts";
import { readPages } from "./pdf/read.ts";
import { fonts } from "./pdf/scene.ts";

type Setup = ReturnType<typeof drawingModel>;
const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const drawingOf = (s: Setup): Drawing => s.store.getSnapshot().drawings![0]!;
const main = (s: Setup): DrawingSheet => drawingOf(s).sheets[0]!;
const ready = (s: Setup) => vi.waitFor(() => expect([s.service.getState().phase, s.service.getState().scene?.pending]).toEqual(["ready", false]), { timeout: 5000 });
const run = async <T = unknown>(s: Setup, command: string, params: object) => okResult<T>(await s.commands.run(command, params));
const textsOf = (scene: SheetScene) => scene.marks.flatMap((m) => (m.kind === "text" ? [m.text] : []));

async function whole() {
  const s = drawingModel("cabinet-corner");
  const answer = await run<{ parts: number; unplaced: { number: number; reason: string }[] }>(s, "drawing.create", { parts: true });
  return { ...s, id: drawingOf(s).id, answer };
}

/** The model built anew with other shapes. */
async function rebuilt(s: Setup) {
  s.engine.control.version += "-new";
  await run(s, "timeline.rename", { step: s.store.getSnapshot().timeline[0]!.id, name: `Seite${s.engine.control.version}` });
}

/** The section along the front dowel, whose stored answer is the one of the text book: the dowels stay whole. */
async function sectioned(s: Setup) {
  const id = drawingOf(s).id;
  await run(s, "drawing.whole", { id, body: { body: "b3" }, whole: true, same: true });
  const view = main(s).views.find((v) => v.kind === "top")!.id;
  return run<{ view: string }>(s, "drawing.view.section", { id, view, points: [{ u: -50, v: 40 }, { u: 250, v: 40 }] });
}

describe("one click on an assembly", () => {
  it("makes the first sheet with numbers, the parts list and a sheet per part in the order of the list, in one undo step", async () => {
    const s = await whole();
    const drawing = drawingOf(s);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
    expect(undoDepth(s.store)).toBe(1);
    expect(drawing.parts!.map((p) => [p.number, p.bodies, p.count])).toEqual([[1, ["b2"], 1], [2, ["b1"], 1], [3, ["b3"], 2]]);
    expect(drawing.sheets.map((x) => [x.list ?? false, x.paper, x.landscape, x.target ?? null])).toEqual([
      [false, "A3", true, null],
      [true, "A4", false, null],
      [false, "A3", true, { kind: "body", body: "b2" }],
      [false, "A3", true, { kind: "body", body: "b1" }],
      [false, "A3", true, { kind: "body", body: "b3" }],
    ]);
    // The dowels are covered in every straight view: they are on the list, have no line, and the answer says so.
    expect(main(s).balloons!.map((b) => b.at.body).sort()).toEqual(["b1", "b2"]);
    expect(s.answer.unplaced).toEqual([expect.objectContaining({ number: 3, reason: "hidden" })]);
    s.store.undo();
    expect(s.store.getSnapshot().drawings ?? []).toEqual([]);
  });

  it("asks for lines of the first sheet only, and each other sheet for its own when it is shown", async () => {
    const s = await whole();
    const lines = () => s.engine.requests.filter((r) => r.type === "drawing.views").map((r) => (r.command["bodies"] as string[]).join());
    expect(new Set(lines())).toEqual(new Set(["b1,b2,b3,b3"]));
    s.service.open(s.id);
    await ready(s);
    const before = lines().length;
    s.service.showSheet(drawingOf(s).sheets[3]!.id);
    await ready(s);
    expect(lines().slice(before)).toEqual(lines().slice(before).map(() => "b1"));
    expect(lines().length).toBeGreaterThan(before);
    // Going back asks for nothing.
    const after = s.engine.requests.length;
    s.service.showSheet(main(s).id);
    await ready(s);
    expect(s.engine.requests).toHaveLength(after);
  });

  it.each(["drawing.parts", "drawing.facts", "drawing.views", "drawing.spots"])("creates nothing when it is cancelled during %s", async (at) => {
    const s = drawingModel("cabinet-corner");
    const before = s.store.getSnapshot();
    s.engine.control.hold.add(at);
    const answer = s.commands.run("drawing.create", { parts: true });
    await vi.waitFor(() => expect(s.engine.held.length).toBeGreaterThan(0));
    expect(s.service.getState().making).toBeDefined();
    s.service.cancel();
    expect(await answer).toMatchObject({ ok: false, error: { details: { drawing: "cancelled" } } });
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.service.getState().making).toBeUndefined();
  });

  it("makes the list without numbers and says why when the lines of the first sheet cannot be calculated", async () => {
    const s = drawingModel("cabinet-corner");
    s.engine.control.fail.set("drawing.views", () => commandError("time_limit"));
    const answer = await run<{ numbersProblem?: string }>(s, "drawing.create", { parts: true });
    expect(answer.numbersProblem).toBeDefined();
    expect(drawingOf(s).sheets).toHaveLength(5);
    expect(main(s).balloons).toBeUndefined();
  });

  it("makes one sheet as before for a single body", async () => {
    const s = drawingModel("bracket");
    await run(s, "drawing.create", { parts: true });
    expect(drawingOf(s).sheets).toHaveLength(1);
    expect(drawingOf(s).parts).toBeUndefined();
  });
});

describe("the sheets of the corner", () => {
  it("shows the section along the dowel with the boards hatched, the dowel whole and the letter at the line and over the section", async () => {
    const s = await whole();
    const { view } = await sectioned(s);
    s.service.open(s.id);
    await ready(s);
    const { scene, problem } = s.service.getState();
    expect(problem).toBeNull();
    const [request] = s.engine.requests.filter((r) => r.type === "drawing.section").map((r) => r.command);
    expect(request).toMatchObject({ bodies: ["b1", "b2", "b3", "b3"], whole: [2, 3], legs: [{ at: expect.any(Number) }] });
    const hatched = new Set(scene!.marks.flatMap((m) => (m.owner.kind === "hatch" ? [m.owner.entry] : [])));
    expect(hatched).toEqual(new Set([0, 1]));
    expect(scene!.marks.filter((m) => m.kind === "text" && m.text === "A" && m.owner.kind !== "frame")).toHaveLength(2);
    expect(textsOf(scene!)).toContain("Section A–A");
    // The hatching lies below every edge.
    const firstEdge = scene!.marks.findIndex((m) => m.owner.kind === "line");
    expect(scene!.marks.findLastIndex((m) => m.owner.kind === "hatch")).toBeLessThan(firstEdge);
    expect(scene!.cuts!.get(view)).toMatchObject({ view: main(s).views.find((v) => v.kind === "top")!.id });
  });

  it("goes with the view it was taken from, in one step", async () => {
    const s = await whole();
    const { view } = await sectioned(s);
    const top = main(s).views.find((v) => v.kind === "top")!.id;
    await run(s, "drawing.view.detail", { id: s.id, view, centre: { u: 0, v: 9.5 }, radius: 15 });
    const before = s.store.getSnapshot();
    await run(s, "drawing.view.remove", { id: s.id, view: top });
    expect(main(s).views.map((v) => v.kind)).toEqual(["front", "left"]);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
    s.store.undo();
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("counts the pages in the title block, with the parts list as the second one", async () => {
    const s = await whole();
    s.service.open(s.id);
    await ready(s);
    expect(textsOf(s.service.getState().scene!)).toContain("1 / 5");
    s.service.showSheet(drawingOf(s).sheets[1]!.id);
    await ready(s);
    const { scene } = s.service.getState();
    expect(textsOf(scene!)).toContain("2 / 5");
    expect([scene!.width, scene!.height]).toEqual([210, 297]);
    expect(textsOf(scene!)).toEqual(expect.arrayContaining(["Boden", "Seite", "Dübel", "200", "160", "19", "⌀8", "30"]));
  });

  it("writes every sheet into one PDF, and says how far it is", async () => {
    const s = await whole();
    await sectioned(s);
    const progress: string[] = [];
    s.service.subscribe(() => {
      const { making } = s.service.getState();
      if (making) progress.push(`${making.done}/${making.total}`);
    });
    const sheets = await s.service.allSheets(s.id);
    expect(sheets.map((x) => [x.pages.length, x.problem])).toEqual([1, 1, 1, 1, 1].map((n) => [n, undefined]));
    expect(progress).toEqual(expect.arrayContaining(["0/5", "4/5", "5/5"]));
    const [first, ...others] = sheets.flatMap((x) => x.pages);
    const { bytes } = writeSheetPdf({ scene: first!, title: "Schrankecke", fonts, picture: () => undefined }, { furtherSheets: others });
    expect(readPages(bytes)).toHaveLength(5);
  });

  it("keeps the sheets that work when one cannot be calculated, and gives the reason of the other", async () => {
    const s = await whole();
    await sectioned(s);
    s.engine.control.fail.set("drawing.section", () => commandError("unsupported_command"));
    const sheets = await s.service.allSheets(s.id);
    expect(sheets.map((x) => x.pages.length)).toEqual([0, 1, 1, 1, 1]);
    expect(sheets[0]!.problem).toBeDefined();
  });

  it("gives the section and a detail of it as DXF in true size", async () => {
    const s = await whole();
    const { view } = await sectioned(s);
    const detail = (await run<{ view: string }>(s, "drawing.view.detail", { id: s.id, view, centre: { u: 0, v: 9.5 }, radius: 15 })).view;
    s.service.open(s.id);
    await ready(s);
    const { input, scene } = s.service.getState();
    const section = dxfOfView(input!, scene!, view);
    if (!section.ok) throw new Error(section.reason);
    expect([Math.round(section.width), Math.round(section.height), section.doubtful, section.leftOut]).toEqual([219, 160, false, []]);
    expect(readDxf(section.bytes).entities.length).toBe(section.entities);
    const part = dxfOfView(input!, scene!, detail);
    if (!part.ok) throw new Error(part.reason);
    expect(Math.max(part.width, part.height)).toBeLessThanOrEqual(30 + 1e-6);
    expect(dxfOfView(input!, scene!, "z999")).toEqual({ ok: false, reason: "notReady" });
  });
});

describe("the parts list follows the model", () => {
  it("shows a changed, a lost and a new part until the user accepts it, and the numbers never change", async () => {
    const s = await whole();
    s.service.open(s.id, drawingOf(s).sheets[1]!.id);
    await ready(s);
    const kinds = () => s.service.getState().scene!.warnings.map((w) => w.kind);
    expect(kinds().filter((k) => k.startsWith("part"))).toEqual([]);
    s.engine.control.sizes.set("b1", { kind: "board", length: 180, width: 160, thickness: 19 });
    await rebuilt(s);
    await vi.waitFor(() => expect(kinds()).toContain("partChanged"), { timeout: 5000 });
    expect(sheetNotices(german, s.service.getState().scene!, () => "").map((n) => n.text)).toContain("Seite hat sich geändert.");
    // The list holds the size of now, and what is stored stays as it was accepted.
    expect(textsOf(s.service.getState().scene!)).toContain("180");
    expect(drawingOf(s).parts!.find((p) => p.number === 2)!.size).toMatchObject({ length: 200 });
    await run(s, "drawing.parts.accept", { id: s.id });
    expect(drawingOf(s).parts!.map((p) => [p.number, p.bodies])).toEqual([[1, ["b2"]], [2, ["b1"]], [3, ["b3"]]]);
    expect(drawingOf(s).parts!.find((p) => p.number === 2)!.size).toMatchObject({ length: 180 });
    await ready(s);
    expect(kinds()).not.toContain("partChanged");
  });

  it("says which body could not be read instead of counting without it", async () => {
    const s = await whole();
    s.service.open(s.id, drawingOf(s).sheets[1]!.id);
    await ready(s);
    s.engine.control.sizes.set("b1", "unbuilt");
    await rebuilt(s);
    await ready(s);
    expect(s.service.getState().scene!.warnings.map((w) => w.kind)).toEqual(expect.arrayContaining(["partUnknown"]));
  });
});

describe("the shown sheet", () => {
  it("is the one that took the place of a removed one, and the removed one again after undo", async () => {
    const s = await whole();
    const [, , third, fourth] = drawingOf(s).sheets;
    s.service.open(s.id, third!.id);
    await ready(s);
    await run(s, "drawing.sheet.remove", { id: s.id, sheet: third!.id });
    await ready(s);
    expect(s.service.getState().sheet).toBe(fourth!.id);
    s.store.undo();
    await ready(s);
    expect(s.service.getState().sheet).toBe(third!.id);
  });

  it("asks for a section only after the places its line hangs on, and says when one of them is gone", async () => {
    const s = await whole();
    const top = main(s).views.find((v) => v.kind === "top")!.id;
    const { view } = await run<{ view: string }>(s, "drawing.view.section", { id: s.id, view: top, points: [{ u: -50, v: 45 }, { u: 250, v: 45 }], holds: [{ leg: 0, to: { kind: "edge", at: { body: "b1" }, edge: "f2:edge:rim+" } }] });
    s.service.open(s.id);
    await ready(s);
    expect(s.service.getState().scene!.warnings.filter((w) => w.kind.startsWith("hold"))).toEqual([]);
    // The engine is asked for the line as the user drew it: 5 mm beside the middle of the hole.
    const at = () => (s.engine.requests.filter((r) => r.type === "drawing.section").at(-1)!.command["legs"] as { at: number }[])[0]!.at;
    expect(at()).toBeCloseTo(-45, 6);
    // The reference goes with another shape of the part: the line stays where it was last, and the sheet says so instead of looking for another edge.
    const gone = s.engine.stored.requests.anchors.anchors.findIndex((r) => r.kind === "edge" && r.edge === "f2:edge:rim+");
    (s.engine.stored.answers.anchors.anchors as unknown[])[gone] = { state: "lost" };
    await rebuilt(s);
    await ready(s);
    const { scene } = s.service.getState();
    expect(scene!.warnings).toContainEqual({ kind: "holdLost", view, letter: "A" });
    expect(at()).toBeCloseTo(-45, 6);
    expect(sheetNotices(german, scene!, () => "").map((n) => n.tone)).toContain("error");
  });

  it("shows the other views when only the section cannot be calculated", async () => {
    const s = await whole();
    await sectioned(s);
    s.engine.control.fail.set("drawing.section", () => commandError("time_limit"));
    s.service.open(s.id);
    await vi.waitFor(() => expect(["ready", "failed"]).toContain(s.service.getState().phase));
    const { scene, problem } = s.service.getState();
    expect(problem).not.toBeNull();
    expect(new Set(scene!.marks.flatMap((m) => (m.owner.kind === "line" ? [m.owner.view] : []))).size).toBe(3);
  });

  it("measures the true value in a detail and in a shortened view", async () => {
    const s = await whole();
    const front = main(s).views.find((v) => v.kind === "front")!.id, left = main(s).views.find((v) => v.kind === "left")!.id;
    const { view } = await run<{ view: string }>(s, "drawing.view.detail", { id: s.id, view: front, centre: { u: 0, v: 9.5 }, radius: 25 });
    await run(s, "drawing.view.shorten", { id: s.id, view: left, keep: { axis: "horizontal", low: 40, high: 40 } });
    const end = (axis: string, which: string) => ({ kind: "extent", axis, end: which });
    const add = (of: string, axis: string, way: string, side: string) => run<{ dimension: { id: string; was: number } }>(s, "drawing.dimension.add", { id: s.id, view: of, kind: "distance", a: end(axis, "low"), b: end(axis, "high"), axis: way, place: { kind: "row", side, row: 0 } });
    const inDetail = await add(view, "x", "horizontal", "below"), acrossBreak = await add(left, "y", "horizontal", "below");
    expect([inDetail.dimension.was, acrossBreak.dimension.was]).toEqual([219, 200]);
    s.service.open(s.id);
    await ready(s);
    const { scene } = s.service.getState();
    expect(textsOf(scene!)).toEqual(expect.arrayContaining(["219", "200"]));
    expect(scene!.dimensions.get(acrossBreak.dimension.id)).toMatchObject({ state: "ok" });
  });
});
