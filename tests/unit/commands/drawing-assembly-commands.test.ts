// The commands of the technical drawings for sheets, sections, details, shortened views, angles, thickness, parts, numbers and notes with a line
// (commands/builtin-drawing-*.ts), on a stand-in engine: one undo step each, the document stays valid, and refusals say why and change nothing.
import { describe, expect, it } from "vitest";
import { commandErrorWords } from "../../../app/src/commands/common.ts";
import type { Drawing, DrawingSheet, DrawingView } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { MAX_DRAWING_SHEETS, type DrawingThickness } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { drawingModel } from "../drawing/fake-drawing-engine.ts";
import { okResult, undoDepth } from "./helpers.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
type Setup = ReturnType<typeof drawingModel> & { id: string };

const drawingOf = (s: Setup): Drawing => s.store.getSnapshot().drawings![0]!;
const sheet = (s: Setup, i = 0): DrawingSheet => drawingOf(s).sheets[i]!;
const viewOf = (s: Setup, kind: DrawingView["kind"], i = 0): DrawingView => sheet(s, i).views.find((v) => v.kind === kind)!;

async function corner(parts = true): Promise<Setup> {
  const s = drawingModel("cabinet-corner");
  const { drawing } = okResult<{ drawing: Drawing }>(await s.commands.run("drawing.create", { parts }));
  return { ...s, id: drawing.id };
}

/** Runs a command that has to be exactly one undo step, and checks undo and redo of it. */
async function step<T = Record<string, unknown>>(s: Setup, command: string, params: object): Promise<T> {
  const before = s.store.getSnapshot(), depth = undoDepth(s.store);
  const answer = okResult<T>(await s.commands.run(command, { id: s.id, ...params }));
  const after = s.store.getSnapshot();
  expect(documentProblems(after)).toEqual([]);
  expect(undoDepth(s.store)).toBe(depth + 1);
  s.store.undo();
  expect(s.store.getSnapshot()).toBe(before);
  s.store.redo();
  expect(s.store.getSnapshot()).toBe(after);
  return answer;
}

/** The reason of a refusal, for `details.drawing`, after checking that nothing changed and that there are words for it. */
async function refused(s: Setup, command: string, params: object): Promise<string> {
  const before = s.store.getSnapshot();
  const answer = await s.commands.run(command, { id: s.id, ...params });
  expect(s.store.getSnapshot()).toBe(before);
  if (answer.ok) throw new Error(`${command} was not refused`);
  const drawing = (answer.error.details as { drawing?: string } | undefined)?.drawing;
  if (drawing !== undefined && !commandErrorWords(german, answer.error)) throw new Error(`There are no words for ${drawing}`);
  return drawing ?? answer.error.code;
}

/** A command that finds everything as it already is. */
async function unchanged(s: Setup, command: string, params: object) {
  const before = s.store.getSnapshot();
  expect(okResult<{ changed: boolean }>(await s.commands.run(command, { id: s.id, ...params })).changed).toBe(false);
  expect(s.store.getSnapshot()).toBe(before);
}

const LINE = [{ u: -50, v: 40 }, { u: 250, v: 40 }];
const edge = (name: string) => ({ kind: "edge", at: { body: "b1" }, edge: name });

describe("the sheets", () => {
  it("adds an empty one, one of a body and one of a component, at the end or behind another, with the title of the first", async () => {
    const s = await corner(false);
    await step(s, "drawing.setTitle", { name: "M. M.", title: "Ecke" });
    await step(s, "drawing.sheet.add", {});
    await step(s, "drawing.sheet.add", { body: "b1", after: sheet(s).id, name: "Seite" });
    expect(drawingOf(s).sheets.map((x) => [x.name, x.views.length])).toEqual([[undefined, 3], ["Seite", 3], [undefined, 0]]);
    expect(sheet(s, 1)).toMatchObject({ target: { kind: "body", body: "b1" }, title: { name: "M. M." } });
    expect(sheet(s, 1).title.title).toBeUndefined();
    expect(sheet(s, 1).dimensions.map((d) => d.was).sort((a, b) => a - b)).toEqual([19, 160, 200]);
    // The first view of an empty sheet; its dimensions come when they are asked for.
    await step(s, "drawing.view.add", { sheet: sheet(s, 2).id, kind: "front" });
    expect(sheet(s, 2).views).toHaveLength(1);
    // Another paper for one sheet leaves the others as they are.
    const others = drawingOf(s).sheets.slice(1);
    await step(s, "drawing.setPaper", { paper: "A4" });
    expect(drawingOf(s).sheets.slice(1)).toEqual(others);
  });

  it("removes, renames and moves one, and keeps the last", async () => {
    const s = await corner();
    const ids = () => drawingOf(s).sheets.map((x) => x.id);
    const [first, list, third] = ids() as [string, string, string];
    await step(s, "drawing.sheet.move", { sheet: third, to: 0 });
    expect(ids().slice(0, 3)).toEqual([third, first, list]);
    await step(s, "drawing.sheet.rename", { sheet: first, name: "  Alles " });
    expect(sheet(s, 1).name).toBe("Alles");
    await step(s, "drawing.sheet.rename", { sheet: first, name: null });
    expect(sheet(s, 1)).not.toHaveProperty("name");
    await unchanged(s, "drawing.sheet.move", { sheet: third, to: 0 });
    for (const id of ids().slice(1)) await step(s, "drawing.sheet.remove", { sheet: id });
    expect(await refused(s, "drawing.sheet.remove", { sheet: ids()[0]! })).toBe("lastSheet");
    expect(await refused(s, "drawing.sheet.remove", { sheet: "z999" })).toBeDefined();
  });

  it("refuses a second parts list, views and dimensions on it, and more sheets than fit", async () => {
    const s = await corner();
    const list = sheet(s, 1).id;
    expect(await refused(s, "drawing.sheet.add", { list: true })).toBe("listExists");
    expect(await refused(s, "drawing.parts.make", {})).toBe("listExists");
    expect(await refused(s, "drawing.view.add", { sheet: list, kind: "top" })).toBe("notOnList");
    expect(await refused(s, "drawing.setScale", { sheet: list, scale: { paper: 1, model: 1 } })).toBe("notOnList");
    expect(await refused(s, "drawing.balloon.add", { sheet: list })).toBe("notOnList");
    const doc = s.store.getSnapshot(), drawing = drawingOf(s);
    const many = Array.from({ length: MAX_DRAWING_SHEETS - drawing.sheets.length }, (_, i) => ({ id: `z${5000 + i}`, paper: "A4" as const, landscape: false, views: [], dimensions: [], title: {}, notes: [] }));
    s.store.commit({ ...doc, nextId: 9000, drawings: [{ ...drawing, sheets: [...drawing.sheets, ...many] }] });
    expect(await refused(s, "drawing.sheet.add", {})).toBe("tooManySheets");
  });

  it("lays the automatic dimensions out another way on every sheet, and only on those with views", async () => {
    const s = await corner();
    await step(s, "drawing.setWay", { way: "chain" });
    expect(drawingOf(s).way).toBe("chain");
    expect(sheet(s, 2).dimensions.length).toBeGreaterThan(0);
    expect(sheet(s, 1).dimensions).toEqual([]);
    // The rest of the sheets hears of paper only for itself.
    const others = drawingOf(s).sheets.filter((_, i) => i !== 2);
    await step(s, "drawing.setPaper", { sheet: sheet(s, 2).id, paper: "A4", landscape: false });
    expect(drawingOf(s).sheets.filter((_, i) => i !== 2)).toEqual(others);
  });
});

describe("sections", () => {
  it("takes one line, leaves the letters in their order and follows a hole", async () => {
    const s = await corner(false);
    const top = viewOf(s, "top").id;
    const { view } = await step<{ view: string }>(s, "drawing.view.section", { view: top, points: LINE, holds: [{ leg: 0, to: edge("f2:edge:rim+") }] });
    const made = sheet(s).views.find((v) => v.id === view)!;
    expect(made).toMatchObject({ kind: "section", from: top, letter: "A", cut: { along: { u: 1, v: 0 }, legs: [{ at: expect.any(Number), hold: { anchor: { kind: "edge", at: { body: "b1", path: ["i1"] }, edge: "f2:edge:rim+" } } }] } });
    // Through the middle of the hole: nothing between it and the line.
    expect(made.cut!.legs[0]!.hold!.v).toBeCloseTo(0, 9);
    await step(s, "drawing.view.section", { view: top, points: [{ u: 100, v: -20 }, { u: 100, v: 220 }], flip: true });
    expect(sheet(s).views.filter((v) => v.kind === "section").map((v) => v.letter)).toEqual(["A", "B"]);
    // Nothing of a cut model is in the document: only the line and its letter.
    expect(Object.keys(made).sort()).toEqual(["cut", "from", "id", "kind", "letter", "omitted", "shown", "sight"]);
  });

  it("moves a piece, turns the line round, frees and holds it, and draws it anew", async () => {
    const s = await corner(false);
    const { view } = await step<{ view: string }>(s, "drawing.view.section", { view: viewOf(s, "top").id, points: LINE, holds: [{ leg: 0, to: edge("f2:edge:rim+") }] });
    const cut = () => sheet(s).views.find((v) => v.id === view)!.cut!;
    await step(s, "drawing.view.editSection", { view, flip: true });
    expect([cut().flip, cut().legs[0]!.hold !== undefined]).toEqual([true, true]);
    await step(s, "drawing.view.editSection", { view, move: { leg: 0, at: -70 } });
    expect(cut().legs).toEqual([{ at: -70 }]);
    await step(s, "drawing.view.editSection", { view, points: [{ u: -50, v: 40 }, { u: 60, v: 40 }, { u: 60, v: 100 }, { u: 250, v: 100 }], letter: "C" });
    expect(cut()).toMatchObject({ flip: true, legs: [{ to: expect.any(Number) }, {}] });
    expect(await refused(s, "drawing.view.editSection", { view, steps: [1, 2] })).toBe("invalid_params");
    expect(await refused(s, "drawing.view.editSection", { view: viewOf(s, "top").id, flip: true })).toBe("notFromHere");
  });

  it("refuses a line beside the part, a pictorial view, a section of a section and a reference that is gone", async () => {
    const s = await corner(false);
    const top = viewOf(s, "top").id;
    await step(s, "drawing.view.add", { kind: "pictorial" });
    expect(await refused(s, "drawing.view.section", { view: top, points: [{ u: -50, v: 900 }, { u: 250, v: 900 }] })).toBe("badLine");
    expect(await refused(s, "drawing.view.section", { view: top, points: [{ u: 5, v: 5 }, { u: 5, v: 5 }] })).toBe("badLine");
    expect(await refused(s, "drawing.view.section", { view: viewOf(s, "pictorial").id, points: LINE })).toBe("notFromHere");
    expect(await refused(s, "drawing.view.section", { view: top, points: LINE, holds: [{ leg: 0, to: edge("gone") }] })).toBe("lost");
    const { view } = await step<{ view: string }>(s, "drawing.view.section", { view: top, points: LINE });
    expect(await refused(s, "drawing.view.section", { view, points: LINE })).toBe("notFromHere");
  });

  it("leaves a body whole at one place or, as the part of the list, at all of them", async () => {
    const s = await corner();
    await step(s, "drawing.whole", { body: { body: "b3", path: ["i3"] }, whole: true });
    expect(drawingOf(s).whole).toEqual([{ body: "b3", path: ["i3"] }]);
    await step(s, "drawing.whole", { body: { body: "b3" }, whole: true, same: true });
    expect(drawingOf(s).whole).toHaveLength(2);
    await unchanged(s, "drawing.whole", { body: { body: "b3" }, whole: true, same: true });
    await step(s, "drawing.whole", { body: { body: "b3" }, whole: false });
    expect(drawingOf(s)).not.toHaveProperty("whole");
  });
});

describe("details and shortened views", () => {
  it("makes a detail at the next larger usual scale, from Z backwards, and changes it", async () => {
    const s = await corner(false);
    const front = viewOf(s, "front").id;
    const { view } = await step<{ view: string }>(s, "drawing.view.detail", { view: front, centre: { u: 0, v: 9.5 }, radius: 12, hold: edge("f1:edge:bottom-front") });
    const detail = () => sheet(s).views.find((v) => v.id === view)!;
    expect(detail()).toMatchObject({ kind: "detail", letter: "Z", scale: { paper: 1, model: 1 }, circle: { u: 0, v: 9.5, radius: 12, hold: expect.anything() } });
    await step(s, "drawing.view.editDetail", { view, radius: 20, scale: { paper: 2, model: 1 } });
    expect(detail()).toMatchObject({ scale: { paper: 2, model: 1 }, circle: { radius: 20, hold: expect.anything() } });
    await step(s, "drawing.view.editDetail", { view, centre: { u: 5, v: 5 } });
    expect(detail().circle).toEqual({ u: 5, v: 5, radius: 20 });
    expect(await refused(s, "drawing.view.detail", { view, centre: { u: 5, v: 5 }, radius: 3 })).toBe("notFromHere");
    await step(s, "drawing.view.detail", { view: front, centre: { u: 100, v: 9.5 }, radius: 12 });
    expect(sheet(s).views.filter((v) => v.kind === "detail").map((v) => v.letter)).toEqual(["Z", "Y"]);
  });

  it("shortens a view by the ends given or by itself, and shows it whole again", async () => {
    const s = await corner(false);
    const left = viewOf(s, "left").id;
    await step(s, "drawing.view.shorten", { view: left, keep: { axis: "horizontal", low: 50, high: 70 } });
    expect(viewOf(s, "left").shorten).toEqual({ axis: "horizontal", low: 50, high: 70 });
    await step(s, "drawing.view.shorten", { view: left, keep: null });
    expect(viewOf(s, "left")).not.toHaveProperty("shorten");
    await step(s, "drawing.view.shorten", { view: left });
    const { shorten } = viewOf(s, "left");
    expect(shorten!.low + shorten!.high).toBeLessThan(200);
    await step(s, "drawing.view.add", { kind: "pictorial" });
    expect(await refused(s, "drawing.view.shorten", { view: viewOf(s, "pictorial").id })).toBe("notFromHere");
  });
});

describe("angles and thickness", () => {
  it("measures the angle between two edges, and what is missing to 180 degrees in the next field", async () => {
    const s = await corner(false);
    const front = viewOf(s, "front").id;
    const { dimension } = await step<{ dimension: { id: string; was: number } }>(s, "drawing.dimension.angle", { view: front, a: edge("f1:edge:front-left"), b: edge("f1:edge:bottom-front"), radius: 15 });
    expect(dimension.was).toBeCloseTo(90, 9);
    await step(s, "drawing.dimension.move", { dimension: dimension.id, place: { kind: "arc", radius: 20, sector: 1 } });
    expect(sheet(s).dimensions.at(-1)).toMatchObject({ kind: "angle", place: { kind: "arc", radius: 20, sector: 1 }, was: 90 });
    expect(await refused(s, "drawing.dimension.angle", { view: front, a: edge("f1:edge:front-left"), b: edge("f1:edge:front-right"), radius: 15 })).toBe("parallel");
    expect(await refused(s, "drawing.dimension.angle", { view: front, a: edge("f1:edge:front-left"), b: edge("f1:edge:top-left"), radius: 15 })).toBe("notInSheet");
    expect(await refused(s, "drawing.dimension.angle", { view: front, a: edge("f1:edge:front-left"), b: edge("gone"), radius: 15 })).toBe("lost");
  });

  it("measures the thickness behind a clicked face, and refuses a face the view shows from its side", async () => {
    const model = drawingModel("worktop");
    const { drawing } = okResult<{ drawing: Drawing }>(await model.commands.run("drawing.create", {}));
    const s: Setup = { ...model, id: drawing.id };
    const facts = s.engine.stored.answers.facts!;
    const face = (at: number) => facts.levels.find((l) => l.axis === "z" && l.at === at)!.faces[0]!;
    const { dimension } = await step<{ dimension: { was: number } }>(s, "drawing.dimension.thickness", { view: viewOf(s, "top").id, at: { body: facts.body }, face: face(38), spot: { u: 100, v: 30 } });
    expect(dimension).toMatchObject({ kind: "thickness", was: 38, a: { face: face(38) }, b: { face: face(0) } });
    expect(await refused(s, "drawing.dimension.thickness", { view: viewOf(s, "front").id, at: { body: facts.body }, face: face(38), spot: { u: 100, v: 30 } })).toBe("notFlat");
    expect(await refused(s, "drawing.dimension.thickness", { view: viewOf(s, "top").id, at: { body: facts.body }, face: "gone", spot: { u: 100, v: 30 } })).toBe("lost");
    // Only a flat side that runs the same way has a thickness; what the engine is not sure of is never a number.
    const says = async (thickness: DrawingThickness) => {
      s.engine.control.thickness = thickness;
      return refused(s, "drawing.dimension.thickness", { view: viewOf(s, "top").id, at: { body: facts.body }, face: face(38), spot: { u: 100, v: 30 } });
    };
    expect(await says({ state: "ok", face: "slope", distance: 21, flat: true, parallel: false })).toBe("noOpposite");
    expect(await says({ state: "unclear", reason: "noOpposite" })).toBe("noOpposite");
    expect(await says({ state: "unclear", reason: "border" })).toBe("unclear");
    expect(await says({ state: "split", pieces: ["a", "b"] })).toBe("unclear");
    expect(await says({ state: "notBuilt" })).toBe("notBuiltNamed");
  });
});

describe("the parts list and its numbers", () => {
  it("is made for a drawing that has none, right behind the sheet that shows everything", async () => {
    const s = await corner(false);
    expect(await refused(s, "drawing.balloon.add", {})).toBe("noParts");
    expect(await refused(s, "drawing.parts.accept", {})).toBe("noParts");
    await step(s, "drawing.parts.make", {});
    expect(drawingOf(s).sheets.map((x) => x.list ?? false)).toEqual([false, true]);
    expect(sheet(s).balloons).toHaveLength(2);
    // The sheet of the list goes and comes back; the numbers stay the same.
    const parts = drawingOf(s).parts;
    await step(s, "drawing.sheet.remove", { sheet: sheet(s, 1).id });
    await step(s, "drawing.parts.make", {});
    expect(drawingOf(s).parts).toEqual(parts);
    expect(sheet(s).balloons).toHaveLength(2);
  });

  it("names a row, leaves it out, moves and deletes one number, and sets only what is missing", async () => {
    const s = await corner();
    const [first, second] = sheet(s).balloons!;
    await step(s, "drawing.parts.edit", { part: first!.part, name: "Seitenwand", off: true });
    expect(drawingOf(s).parts!.find((p) => p.id === first!.part)).toMatchObject({ name: "Seitenwand", off: true });
    await step(s, "drawing.parts.edit", { part: first!.part, name: null, off: false });
    await step(s, "drawing.balloon.move", { balloon: second!.id, place: { side: "above", offset: 12, shift: 5 } });
    expect(sheet(s).balloons![0]).toEqual(first);
    expect(sheet(s).balloons![1]).toMatchObject({ place: { side: "above", offset: 12, shift: 5 } });
    expect(sheet(s).balloons![1]).not.toHaveProperty("automatic");
    await step(s, "drawing.balloon.delete", { balloon: first!.id });
    const left = sheet(s).balloons![0];
    await step(s, "drawing.balloon.add", {});
    expect(sheet(s).balloons![0]).toEqual(left);
    expect(sheet(s).balloons!.map((b) => b.part).sort()).toEqual([first!.part, second!.part].sort());
    expect(await refused(s, "drawing.balloon.move", { balloon: "z999", tip: null })).toBeDefined();
  });

  it("changes nothing when every row is as it was accepted", async () => {
    const s = await corner();
    await unchanged(s, "drawing.parts.accept", {});
    expect(undoDepth(s.store)).toBe(1);
  });
});

describe("notes with a line", () => {
  it("adds, changes and deletes one, and refuses an empty text", async () => {
    const s = await corner(false);
    const view = viewOf(s, "front").id;
    const spot = { kind: "edge", at: { body: "b1" }, edge: "f1:edge:front-left" };
    const { callout } = await step<{ callout: { id: string } }>(s, "drawing.callout.add", { view, spot, share: 0.25, text: " Furnier ", to: { x: 12, y: -8 } });
    expect(sheet(s).callouts).toEqual([{ id: callout.id, view, spot: { kind: "edge", at: { body: "b1", path: ["i1"] }, edge: "f1:edge:front-left" }, share: 0.25, text: "Furnier", to: { x: 12, y: -8 } }]);
    await step(s, "drawing.callout.edit", { callout: callout.id, text: "Kante", to: { x: 20, y: -8 } });
    expect(sheet(s).callouts![0]).toMatchObject({ text: "Kante", to: { x: 20 }, share: 0.25 });
    expect(await refused(s, "drawing.callout.edit", { callout: callout.id, text: "  " })).toBeDefined();
    await step(s, "drawing.callout.delete", { callout: callout.id });
    expect(sheet(s)).not.toHaveProperty("callouts");
  });
});
