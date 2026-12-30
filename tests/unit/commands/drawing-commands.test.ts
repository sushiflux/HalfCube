// The commands of the technical drawings (commands/builtin-drawing.ts) on a stand-in engine with the stored answers of a small model: one undo step each, nothing
// calculated in the document, only the named dimension moves, and the usual refusals.
import { describe, expect, it } from "vitest";
import { commandErrorWords } from "../../../app/src/commands/common.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { Drawing, DrawingAnchor, DrawingDimension } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { leftOutRefs } from "../../../app/src/drawing/shown.ts";
import { SurfacePictures } from "../../../app/src/materials/surface-pictures.ts";
import { asFile, checker, drawn } from "../../fixtures/surfaces/patterns.ts";
import { commandError, drawingModel } from "../drawing/fake-drawing-engine.ts";
import { okResult, undoDepth } from "./helpers.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);

type Setup = ReturnType<typeof drawingModel>;

const drawingOf = (s: Setup): Drawing => s.store.getSnapshot().drawings![0]!;
const sheetOf = (s: Setup) => drawingOf(s).sheets[0]!;

async function created(model: "bracket" | "worktop" = "bracket") {
  const s = drawingModel(model);
  const { drawing } = okResult<{ drawing: Drawing }>(await s.commands.run("drawing.create", {}));
  return { ...s, id: drawing.id };
}

/** Runs a command that has to be exactly one undo step, and checks undo and redo of it. */
async function step(s: Setup, command: string, params: object) {
  const before = s.store.getSnapshot(), depth = undoDepth(s.store);
  const answer = await s.commands.run(command, params);
  okResult(answer);
  const after = s.store.getSnapshot();
  expect(documentProblems(after)).toEqual([]);
  expect(undoDepth(s.store)).toBe(depth + 1);
  s.store.undo();
  expect(s.store.getSnapshot()).toBe(before);
  s.store.redo();
  expect(s.store.getSnapshot()).toBe(after);
  return answer;
}

async function refused(s: Setup, command: string, params: object) {
  const before = s.store.getSnapshot();
  const answer = await s.commands.run(command, params);
  expect(s.store.getSnapshot()).toBe(before);
  if (answer.ok) throw new Error(`${command} was not refused`);
  return answer.error;
}

/** A dimension between two ends of the whole model, as a user would add it. */
const width = (s: Setup, view: string) => ({
  id: drawingOf(s).id,
  view,
  kind: "distance",
  a: { kind: "extent", axis: "x", end: "low" },
  b: { kind: "extent", axis: "x", end: "high" },
  axis: "horizontal",
  place: { kind: "row", side: "below", row: 3 },
});

const frontView = (s: Setup) => sheetOf(s).views.find((v) => v.kind === "front")!.id;

describe("a new drawing", () => {
  it("is one undo step with its whole sheet, and stores only references and was", async () => {
    const s = drawingModel("bracket");
    await step(s, "drawing.create", {});
    const drawing = drawingOf(s);
    expect(drawing).toMatchObject({ name: "Winkel", way: "base", target: { kind: "component", component: "root" } });
    expect(sheetOf(s).views.length).toBeGreaterThan(1);
    expect(sheetOf(s).dimensions.length).toBeGreaterThan(0);
    expect(sheetOf(s).dimensions.every((d) => d.automatic === true && d.was > 0)).toBe(true);
    expect(sheetOf(s)).not.toHaveProperty("scale");
    expect(s.engine.count("drawing.views")).toBe(0);
    expect(s.store.getSnapshot().format).toBeGreaterThanOrEqual(11);
  });

  it("is numbered when the name is taken, and can be of a single body", async () => {
    const s = await created();
    okResult(await s.commands.run("drawing.create", {}));
    okResult(await s.commands.run("drawing.create", { body: "b27", way: "chain" }));
    expect(s.store.getSnapshot().drawings!.map((d) => d.name)).toEqual(["Winkel", "Winkel 2", "Winkel 3"]);
    expect(s.store.getSnapshot().drawings![2]!.target).toEqual({ kind: "body", body: "b27" });
  });

  it("is refused for what is not there, for two targets and with nothing visible", async () => {
    const s = drawingModel("bracket");
    expect((await refused(s, "drawing.create", { body: "b99" })).code).toBe("not_found");
    expect((await refused(s, "drawing.create", { component: "c99" })).code).toBe("not_found");
    expect((await refused(s, "drawing.create", { body: "b27", component: "root" })).code).toBe("invalid_params");
    okResult(await s.commands.run("body.setVisible", { bodies: ["b27"], visible: false }));
    const error = await refused(s, "drawing.create", {});
    expect(commandErrorWords(german, error)).toBe(catalogues.de.main.drawing.refused.nothingShown);
  });

  it("is refused while the engine cannot measure, and says why", async () => {
    const s = drawingModel("bracket");
    s.engine.control.fail.set("drawing.anchors", () => commandError("kernel_failed"));
    const error = await refused(s, "drawing.create", {});
    expect(error).toMatchObject({ code: "engine", details: { problem: "engine_error" } });
  });

  it("is not made while a dialog owns the preview", async () => {
    const s = drawingModel("bracket");
    const release = s.commands.workspace.claimDialog("extrude")!;
    expect((await refused(s, "drawing.create", {})).code).toBe("busy");
    release();
    okResult(await s.commands.run("drawing.create", {}));
  });
});

describe("changing a drawing", () => {
  it("renames and deletes, one undo step each, and refuses a bad name", async () => {
    const s = await created();
    await step(s, "drawing.rename", { id: s.id, name: "  Halter  " });
    expect(drawingOf(s).name).toBe("Halter");
    expect((await refused(s, "drawing.rename", { id: s.id, name: "x".repeat(90) })).code).toBe("refused");
    expect((await refused(s, "drawing.rename", { id: "z999", name: "a" })).code).toBe("not_found");
    await step(s, "drawing.delete", { id: s.id });
    expect(s.store.getSnapshot()).not.toHaveProperty("drawings");
  });

  it("makes the automatic dimensions again for another way, paper or scale, and leaves the user's", async () => {
    const s = await created();
    const own = okResult<{ dimension: DrawingDimension }>(await s.commands.run("drawing.dimension.add", width(s, frontView(s)))).dimension;
    for (const [command, params] of [
      ["drawing.setPaper", { paper: "A2" }],
      ["drawing.setScale", { scale: { paper: 1, model: 2 } }],
      ["drawing.setWay", { way: "chain" }],
    ] as const) {
      await step(s, command, { id: s.id, ...params });
      expect(sheetOf(s).dimensions.filter((d) => !d.automatic)).toEqual([own]);
      expect(sheetOf(s).dimensions.some((d) => d.automatic)).toBe(true);
    }
    expect(sheetOf(s).paper).toBe("A2");
    const unchangedAnswer = okResult<{ changed: boolean }>(await s.commands.run("drawing.setWay", { id: s.id, way: "chain" }));
    expect(unchangedAnswer.changed).toBe(false);
  });

  it("changes the paper even when nothing can be measured, and keeps the dimensions", async () => {
    const s = await created();
    s.engine.control.fail.set("drawing.anchors", () => commandError("kernel_failed"));
    s.engine.control.version = "-new";
    okResult(await s.commands.run("timeline.rename", { step: s.store.getSnapshot().timeline[0]!.id, name: "Grundriss" }));
    const dimensions = sheetOf(s).dimensions;
    const answer = okResult<{ renewed: boolean }>(await s.commands.run("drawing.setPaper", { id: s.id, paper: "A4" }));
    expect(answer.renewed).toBe(false);
    expect(sheetOf(s)).toMatchObject({ paper: "A4", dimensions });
  });

  it("adds, moves, sets and removes views; a removed view takes its dimensions along", async () => {
    const s = await created();
    const added = okResult<{ view: string }>(await s.commands.run("drawing.view.add", { id: s.id, kind: "right" })).view;
    expect(sheetOf(s).views.at(-1)).toMatchObject({ kind: "right", from: frontView(s) });
    await step(s, "drawing.view.move", { id: s.id, view: added, place: { x: 100, y: 60 } });
    await step(s, "drawing.view.set", { id: s.id, view: added, hidden: true, smooth: true, from: null });
    await step(s, "drawing.setGrain", { id: s.id, view: added, grain: "vertical" });
    await step(s, "drawing.setSight", { id: s.id, view: added, sight: [{ kind: "edge", at: { body: "b27" }, edge: "f28:end:l1" }] });
    expect(sheetOf(s).views.at(-1)).toMatchObject({ place: { x: 100, y: 60 }, hidden: true, smooth: true, grain: "vertical" });
    const front = frontView(s);
    const gone = sheetOf(s).dimensions.filter((d) => d.view === front).length;
    const answer = okResult<{ removedDimensions: number }>(await s.commands.run("drawing.view.remove", { id: s.id, view: front }));
    expect(answer.removedDimensions).toBe(gone);
    expect(sheetOf(s).views.some((v) => v.from === front)).toBe(false);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
    expect((await refused(s, "drawing.view.move", { id: s.id, view: front, place: null })).code).toBe("not_found");
  });

  it("fills the title block and the notes, and takes a field back with null", async () => {
    const s = await created();
    await step(s, "drawing.setTitle", { id: s.id, title: "Halter", tolerance: "±0,2", notes: ["Entgraten"] });
    await step(s, "drawing.setTitle", { id: s.id, title: null });
    expect(sheetOf(s)).toMatchObject({ title: { tolerance: "±0,2" }, notes: ["Entgraten"] });
    expect(sheetOf(s).title).not.toHaveProperty("title");
    const error = await refused(s, "drawing.setTitle", { id: s.id, name: "a\nb" });
    expect(commandErrorWords(german, error)).toBe(catalogues.de.main.drawing.refused.badText);
  });
});

describe("dimensions", () => {
  it("adds one with the value measured now, and moving it moves no other", async () => {
    const s = await created();
    const before = sheetOf(s).dimensions;
    const { dimension } = okResult<{ dimension: DrawingDimension }>(await step(s, "drawing.dimension.add", width(s, frontView(s))));
    expect(dimension).not.toHaveProperty("automatic");
    expect(dimension.was).toBeGreaterThan(0);
    const automatic = before[0]!;
    await step(s, "drawing.dimension.move", { id: s.id, dimension: automatic.id, place: automatic.kind === "distance" ? { kind: "line", side: "above", offset: 14 } : { kind: "leader", to: { x: 9, y: -9 } } });
    const after = sheetOf(s).dimensions;
    expect(after.find((d) => d.id === automatic.id)).not.toHaveProperty("automatic");
    expect(after.filter((d) => d.id !== automatic.id)).toEqual([...before.filter((d) => d.id !== automatic.id), dimension]);
    await step(s, "drawing.dimension.set", { id: s.id, dimension: dimension.id, before: "ca. ", bracket: true });
    await step(s, "drawing.dimension.delete", { id: s.id, dimension: dimension.id });
    expect(sheetOf(s).dimensions.map((d) => d.id)).toEqual(before.map((d) => d.id));
  });

  it("is refused where the reference is not there or the view is not", async () => {
    const s = await created();
    const lost: DrawingAnchor = { kind: "edge", at: { body: "b27" }, edge: "f28:nothing" };
    const error = await refused(s, "drawing.dimension.add", { ...width(s, frontView(s)), a: lost });
    expect(commandErrorWords(german, error)).toBe(catalogues.de.main.drawing.refused.lost);
    expect((await refused(s, "drawing.dimension.add", { ...width(s, "z999") })).code).toBe("not_found");
    expect((await refused(s, "drawing.dimension.add", { ...width(s, frontView(s)), a: { kind: "edge" } })).code).toBe("invalid_params");
    expect((await refused(s, "drawing.dimension.add", { ...width(s, frontView(s)), place: { kind: "leader", to: { x: 1, y: 1 } } })).code).toBe("refused");
  });

  it("accepts a changed value, one or all, and writes was only then", async () => {
    const s = await created();
    const { dimension } = okResult<{ dimension: DrawingDimension }>(await s.commands.run("drawing.dimension.add", width(s, frontView(s))));
    // As if the part had been another when the values were accepted.
    const stale = s.store.getSnapshot();
    s.store.commit({ ...stale, drawings: stale.drawings!.map((d) => ({ ...d, sheets: d.sheets.map((sheet) => ({ ...sheet, dimensions: sheet.dimensions.map((x) => ({ ...x, was: x.was + 5 })) })) })) });
    await step(s, "drawing.dimension.confirm", { id: s.id, dimension: dimension.id });
    expect(sheetOf(s).dimensions.find((d) => d.id === dimension.id)!.was).toBe(dimension.was);
    const answer = okResult<{ confirmed: number }>(await s.commands.run("drawing.dimension.confirm", { id: s.id }));
    expect(answer.confirmed).toBe(sheetOf(s).dimensions.length - 1);
    expect(sheetOf(s).dimensions.every((d) => d.was >= 0)).toBe(true);
    expect(okResult<{ confirmed: number }>(await s.commands.run("drawing.dimension.confirm", { id: s.id })).confirmed).toBe(0);
  });

  it("attaches one anew and keeps its place; renew brings the automatic ones back and keeps the user's", async () => {
    const s = await created();
    const all = sheetOf(s).dimensions.length;
    const front = frontView(s);
    const first = sheetOf(s).dimensions.find((d) => d.view === front && d.kind === "distance" && (d.place.kind === "row" || d.place.kind === "line") && (d.place.side === "above" || d.place.side === "below"))!;
    await step(s, "drawing.dimension.reattach", { id: s.id, dimension: first.id, a: { kind: "extent", axis: "x", end: "low" }, b: { kind: "extent", axis: "x", end: "high" } });
    const attached = sheetOf(s).dimensions.find((d) => d.id === first.id)!;
    expect(attached).not.toHaveProperty("automatic");
    expect(attached.place).toEqual(first.place);
    await step(s, "drawing.dimension.renew", { id: s.id });
    expect(sheetOf(s).dimensions.find((d) => d.id === first.id)).toEqual(attached);
    expect(sheetOf(s).dimensions.length).toBeGreaterThanOrEqual(all);
    const nothing = okResult<{ changed: boolean }>(await s.commands.run("drawing.dimension.renew", { id: s.id }));
    expect(nothing.changed).toBe(false);
  });
});

/** A second body beside the one of the stored model; the stand-in engine does not build it, the drawing lists it all the same. */
function withSecondBody(visible: boolean) {
  const s = drawingModel("bracket");
  s.store.commit((d) => ({ ...d, components: d.components.map((c) => (c.id === "root" ? { ...c, bodies: [...c.bodies, { ...c.bodies[0]!, id: "b99", name: "Deckel", visible }] } : c)) }));
  return s;
}

const shownBodies = async (s: Setup) => (await s.service.measureTarget(drawingOf(s).target, leftOutRefs(sheetOf(s)))).entries.map((e) => e.body);

describe("the eye", () => {
  it("decides what a new drawing leaves out, and changes nothing of a finished one", async () => {
    const s = withSecondBody(false);
    okResult(await s.commands.run("drawing.create", {}));
    for (const view of sheetOf(s).views) expect(view.omitted).toEqual([{ kind: "body", at: { body: "b99" } }]);
    expect(await shownBodies(s)).toEqual(["b27"]);

    okResult(await s.commands.run("body.setVisible", { bodies: ["b99"], visible: true }));
    okResult(await s.commands.run("body.setVisible", { bodies: ["b27"], visible: false }));
    expect(await shownBodies(s)).toEqual(["b27"]);
    okResult(await s.commands.run("drawing.dimension.add", width(s, frontView(s))));

    const added = okResult<{ view: string }>(await s.commands.run("drawing.view.add", { id: drawingOf(s).id, kind: "right" })).view;
    expect(sheetOf(s).views.find((v) => v.id === added)!.omitted).toEqual([{ kind: "body", at: { body: "b99" } }]);
  });
});

describe("deleted automatic dimensions", () => {
  const targets = (s: Setup) => sheetOf(s).dimensions.map((d) => JSON.stringify([d.view, d.kind, d.a, d.b]));

  it("stay away over another paper and scale, and come back with make again or another way", async () => {
    const s = await created();
    const all = targets(s);
    const gone = sheetOf(s).dimensions[0]!;
    const deleted = JSON.stringify([gone.view, gone.kind, gone.a, gone.b]);
    okResult(await s.commands.run("drawing.dimension.delete", { id: s.id, dimension: gone.id }));
    for (const [command, params] of [
      ["drawing.setPaper", { paper: "A2" }],
      ["drawing.setScale", { scale: { paper: 1, model: 2 } }],
      ["drawing.setScale", { scale: null }],
    ] as const) {
      await step(s, command, { id: s.id, ...params });
      expect(targets(s)).not.toContain(deleted);
      expect(targets(s)).toHaveLength(all.length - 1);
    }
    await step(s, "drawing.dimension.renew", { id: s.id });
    expect(targets(s)).toContain(deleted);
    expect(targets(s)).toHaveLength(all.length);
  });

  it("come back with another way of dimensioning", async () => {
    const s = await created();
    const all = sheetOf(s).dimensions.length;
    for (const d of sheetOf(s).dimensions) okResult(await s.commands.run("drawing.dimension.delete", { id: s.id, dimension: d.id }));
    okResult(await s.commands.run("drawing.setPaper", { id: s.id, paper: "A2" }));
    expect(sheetOf(s).dimensions).toEqual([]);
    okResult(await s.commands.run("drawing.setWay", { id: s.id, way: "chain" }));
    expect(sheetOf(s).dimensions.length).toBeGreaterThan(0);
    okResult(await s.commands.run("drawing.setWay", { id: s.id, way: "base" }));
    expect(sheetOf(s).dimensions).toHaveLength(all);
  });

  it("keep id and accepted value, and what no layout gives stays as it is", async () => {
    const s = await created();
    const kept = sheetOf(s).dimensions[0]!;
    // As after a change of the part: an automatic dimension the layout does not know, and one whose value was accepted before the part changed.
    const odd: DrawingDimension = { ...kept, id: "z900", a: { kind: "edge", at: { body: "b27" }, edge: "f28:gone" }, automatic: true };
    const now = s.store.getSnapshot();
    s.store.commit({ ...now, nextId: 901, drawings: now.drawings!.map((d) => ({ ...d, sheets: d.sheets.map((sheet) => ({ ...sheet, dimensions: [...sheet.dimensions.map((x) => (x.id === kept.id ? { ...x, was: x.was + 5 } : x)), odd] })) })) });
    okResult(await s.commands.run("drawing.setPaper", { id: s.id, paper: "A2" }));
    expect(sheetOf(s).dimensions.find((d) => d.id === "z900")).toEqual(odd);
    expect(sheetOf(s).dimensions.find((d) => d.id === kept.id)?.was).toBe(kept.was + 5);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
  });
});

describe("the projection method", () => {
  it("is set for the document and lays out its drawings again in one step; what was deleted or moved stays so", async () => {
    const s = await created();
    okResult(await s.commands.run("drawing.create", { way: "chain" }));
    const side = sheetOf(s).views.find((v) => v.kind !== "front")!.id;
    okResult(await s.commands.run("drawing.view.move", { id: s.id, view: side, place: { x: 100, y: 60 } }));
    const gone = sheetOf(s).dimensions[0]!.id;
    okResult(await s.commands.run("drawing.dimension.delete", { id: s.id, dimension: gone }));
    const count = sheetOf(s).dimensions.length;
    await step(s, "drawing.setProjection", { projection: "third" });
    expect(s.store.getSnapshot().settings.projection).toBe("third");
    expect(sheetOf(s).dimensions).toHaveLength(count);
    expect(sheetOf(s).views.find((v) => v.id === side)!.place).toEqual({ x: 100, y: 60 });
    const before = s.store.getSnapshot();
    expect(okResult<{ changed: boolean }>(await s.commands.run("drawing.setProjection", { projection: "third" })).changed).toBe(false);
    expect(s.store.getSnapshot()).toBe(before);
    await step(s, "drawing.setProjection", { projection: "first" });
    expect(s.store.getSnapshot().settings).not.toHaveProperty("projection");
  });

  it("can be set in a document without a drawing", async () => {
    const s = drawingModel("bracket");
    await step(s, "drawing.setProjection", { projection: "third" });
    expect(s.store.getSnapshot().settings.projection).toBe("third");
  });
});

describe("the logo of the title block", () => {
  async function withPicture() {
    const s = await created();
    // No decoder in Node.
    const pictures = new SurfacePictures(s.model.meshes, { decode: (_f, { width, height }) => Promise.resolve({ width, height, rgba: new Uint8Array(width * height * 4) }) });
    Object.defineProperty(s.model, "surfacePictures", { value: pictures });
    const taken = await pictures.take((await asFile(checker(32))).bytes);
    if (!taken.ok) throw new Error(taken.code);
    return { ...s, picture: taken.picture, release: taken.release };
  }

  it("is set and taken away, one undo step each, and keeps the rest of the title block", async () => {
    const s = await withPicture();
    okResult(await s.commands.run("drawing.setTitle", { id: s.id, title: "Halter" }));
    await step(s, "drawing.setLogo", { id: s.id, logo: s.picture.checksum });
    s.release();
    expect(sheetOf(s).title).toEqual({ title: "Halter", logo: s.picture });
    expect(s.model.meshes.bytesOf(s.picture.checksum)).toBeDefined();
    await step(s, "drawing.setLogo", { id: s.id, logo: null });
    expect(sheetOf(s).title).toEqual({ title: "Halter" });
  });

  it("is refused for a picture larger than a logo may be", async () => {
    const s = await withPicture();
    const taken = await s.model.surfacePictures.take((await asFile(drawn(4001, 4, () => [0, 0, 0]))).bytes);
    if (!taken.ok) throw new Error(taken.code);
    expect((await refused(s, "drawing.setLogo", { id: s.id, logo: taken.picture.checksum })).details).toMatchObject({ drawing: "logoTooLarge" });
    taken.release();
  });

  it("is refused for a picture that was not taken over", async () => {
    const s = await withPicture();
    expect((await refused(s, "drawing.setLogo", { id: s.id, logo: "0".repeat(64) })).code).toBe("not_found");
    expect((await refused(s, "drawing.setLogo", { id: "z999", logo: null })).code).toBe("not_found");
  });
});

describe("a pictorial view", () => {
  it("takes no dimension: add, attach anew and label are refused in plain words", async () => {
    const s = await created();
    const view = okResult<{ view: string }>(await s.commands.run("drawing.view.add", { id: s.id, kind: "pictorial" })).view;
    const plain = catalogues.de.main.drawing.refused.noDimensionsHere;
    expect(commandErrorWords(german, await refused(s, "drawing.dimension.add", width(s, view)))).toBe(plain);
    // As a document from before could hold one.
    const kept = sheetOf(s).dimensions[0]!;
    const now = s.store.getSnapshot();
    s.store.commit({ ...now, drawings: now.drawings!.map((d) => ({ ...d, sheets: d.sheets.map((sheet) => ({ ...sheet, dimensions: sheet.dimensions.map((x) => (x.id === kept.id ? { ...x, view } : x)) })) })) });
    const attach = { id: s.id, dimension: kept.id, a: { kind: "extent", axis: "x", end: "low" }, b: { kind: "extent", axis: "x", end: "high" } };
    expect(commandErrorWords(german, await refused(s, "drawing.dimension.reattach", attach))).toBe(plain);
    expect(commandErrorWords(german, await refused(s, "drawing.dimension.set", { id: s.id, dimension: kept.id, before: "ca. " }))).toBe(plain);
  });
});

describe("picking the first place of a leader again", () => {
  it("counts the other places again: all of the same size, none of another", async () => {
    const s = await created("worktop");
    const four = sheetOf(s).dimensions.find((d) => d.kind === "radius" && d.was === 5)!;
    const large = sheetOf(s).dimensions.find((d) => d.kind === "radius" && d.was === 10)!;
    expect(four.more).toHaveLength(3);
    const [other] = four.more!;
    await step(s, "drawing.dimension.reattach", { id: s.id, dimension: four.id, a: other });
    const moved = sheetOf(s).dimensions.find((d) => d.id === four.id)!;
    expect(moved.a).toEqual(other);
    expect(moved.more).toHaveLength(3);
    expect(moved.more).toContainEqual(four.a);
    await step(s, "drawing.dimension.reattach", { id: s.id, dimension: four.id, a: large.a });
    const resized = sheetOf(s).dimensions.find((d) => d.id === four.id)!;
    expect(resized).toMatchObject({ a: large.a, was: 10 });
    expect(resized).not.toHaveProperty("more");
  });
});

describe("the drawing workspace", () => {
  it("lets the drawing commands run and nothing that changes the model", async () => {
    const s = await created();
    expect(s.commands.workspace.setMode("drawing")).toBe(true);
    okResult(await s.commands.run("drawing.rename", { id: s.id, name: "Blatt" }));
    okResult(await s.commands.run("edit.undo", {}));
    const error = await refused(s, "body.rename", { body: "b27", name: "x" });
    expect(error).toMatchObject({ code: "unavailable", details: { reason: "workspace" } });
    const drawing = s.commands.list().map((c) => c.id).filter((c) => c.startsWith("drawing."));
    expect(s.commands.list().filter((c) => drawing.includes(c.id) && c.availability.available)).toHaveLength(drawing.length);
  });
});
