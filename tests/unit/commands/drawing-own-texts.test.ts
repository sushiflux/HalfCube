// The commands for what the user writes on a sheet: tolerances and fits, paper of any size, title block, table of changes, shapes and pictures. On a stand-in engine with
// the stored answers of a small model.
import { describe, expect, it } from "vitest";
import type { DrawingDimension, DrawingTolerance } from "../../../app/src/document/types.ts";
import { boxesOverlap, type Segment } from "../../../app/src/drawing/dimension.ts";
import type { SceneMark, SheetScene, SheetTemplate } from "../../../app/src/drawing/types.ts";
import type { DrawingDefaults } from "../../../app/src/model/drawing-edit.ts";
import { SurfacePictures } from "../../../app/src/materials/surface-pictures.ts";
import { asFile, checker } from "../../fixtures/surfaces/patterns.ts";
import { commandError, drawingModel } from "../drawing/fake-drawing-engine.ts";
import { okResult } from "./helpers.ts";
import { drawingIn, refusal, step, type Runs } from "./drawing-steps.ts";

async function created() {
  const s = drawingModel("bracket");
  okResult(await s.commands.run("drawing.create", {}));
  return s;
}
const sheetOf = (s: Runs) => drawingIn(s).sheets[0]!;
const ofKind = (s: Runs, kind: DrawingDimension["kind"]): DrawingDimension[] => sheetOf(s).dimensions.filter((d) => d.kind === kind);
const now = (s: Runs, id: string): DrawingDimension => sheetOf(s).dimensions.find((d) => d.id === id)!;

describe("a stored template", () => {
  const template = { paper: "A2", landscape: false, zones: true, way: "chain", title: { edges: "entgratet", general: { kind: "iso2768_1989", grade: "m" } }, notes: ["Hinweis"] } satisfies SheetTemplate as SheetTemplate;
  const withDefaults = (defaults: Partial<DrawingDefaults>) => drawingModel("bracket", undefined, { name: "", tolerance: "", date: "", ...defaults });

  it("is what a new drawing begins with, not a sheet that is added later", async () => {
    const s = withDefaults({ template, name: "Erika" });
    expect(okResult(await s.commands.run("drawing.create", {}))).not.toHaveProperty("templateIgnored");
    expect(drawingIn(s).way).toBe("chain");
    expect(sheetOf(s)).toMatchObject({ paper: "A2", landscape: false, zones: true, notes: ["Hinweis"], title: { ...template.title, name: "Erika" } });
    await step(s, "drawing.sheet.add", {});
    expect(drawingIn(s).sheets[1]).toMatchObject({ notes: [] });
    expect(drawingIn(s).sheets[1]!.title).not.toHaveProperty("edges");
  });

  it("gives way to what was asked for, and a damaged one is told of", async () => {
    const asked = withDefaults({ template });
    okResult(await asked.commands.run("drawing.create", { way: "table" }));
    expect(drawingIn(asked).way).toBe("table");
    const damaged = withDefaults({ templateDamaged: true });
    expect(okResult(await damaged.commands.run("drawing.create", {}))).toMatchObject({ templateIgnored: true });
  });
});

describe("a tolerance", () => {
  const set = (s: Runs, dimension: string, tolerance: object | null) => step(s, "drawing.dimension.setTolerance", { dimension, tolerance });

  it("is stored as the user gave it, and null takes it away", async () => {
    const s = await created(), { id } = ofKind(s, "distance")[0]!;
    const given: DrawingTolerance[] = [
      { kind: "even", value: 0.1 },
      { kind: "deviations", upper: 0.2, lower: -0.1 },
      { kind: "limits", upper: 0.2, lower: 0 },
      { kind: "fit", code: "h7", show: "both", partner: "H8" },
    ];
    for (const tolerance of given) {
      await set(s, id, tolerance);
      expect(now(s, id).tolerance).toEqual(tolerance);
    }
    await set(s, id, null);
    expect(now(s, id)).not.toHaveProperty("tolerance");
  });

  it("takes the place of a frame and of brackets, and they that of a tolerance", async () => {
    const s = await created(), { id } = ofKind(s, "distance")[0]!;
    await step(s, "drawing.dimension.set", { dimension: id, exact: true });
    await set(s, id, { kind: "even", value: 0.1 });
    expect(now(s, id)).not.toHaveProperty("exact");
    await step(s, "drawing.dimension.set", { dimension: id, exact: true });
    expect(now(s, id)).toMatchObject({ exact: true });
    expect(now(s, id)).not.toHaveProperty("tolerance");
  });

  it("is refused in words when it makes no sense", async () => {
    const s = await created(), { id } = ofKind(s, "distance")[0]!, say = (tolerance: object) => refusal(s, "drawing.dimension.setTolerance", { dimension: id, tolerance });
    expect(await say({ kind: "deviations", upper: -0.2, lower: 0.1 })).toBe("toleranceOrder");
    expect(await say({ kind: "fit", code: "7H" })).toBe("fitForm");
    expect(await say({ kind: "fit", code: "H7", partner: "H8" })).toBe("fitPartner");
    expect(await say({ kind: "even" })).toBe("invalid_params");
    expect(await say({ kind: "deviations", upper: 1 })).toBe("invalid_params");
  });

  it("is copied to the one dimension that is named", async () => {
    const s = await created(), [a, b, ...others] = ofKind(s, "distance") as [DrawingDimension, DrawingDimension, ...DrawingDimension[]];
    expect(await refusal(s, "drawing.dimension.copyTolerance", { from: a.id, to: b.id })).toBe("noTolerance");
    await set(s, a.id, { kind: "even", value: 0.1 });
    await step(s, "drawing.dimension.copyTolerance", { from: a.id, to: b.id });
    expect(now(s, b.id).tolerance).toEqual({ kind: "even", value: 0.1 });
    for (const other of others) expect(now(s, other.id)).toBe(other);
  });

  it("changes its own dimension alone: every other mark stays where it is, and the lines of other dimensions are at most interrupted behind its number", async () => {
    const s = await created(), sheet = async (): Promise<SheetScene> => (await s.service.sheetAhead(drawingIn(s), sheetOf(s))).pages[0]!;
    const lines = (m: SceneMark): Segment[] => (m.kind === "stroke" ? m.curves.flatMap((c): Segment[] => (c.kind === "line" ? [[c.start, c.end]] : [])) : []);
    const before = await sheet(), others = (scene: SheetScene, id: string) => scene.marks.filter((m) => !(m.owner.kind === "dimension" && m.owner.id === id));
    const measuring = (m: SceneMark) => m.owner.kind === "dimension" && m.kind === "stroke", still = (marks: readonly SceneMark[]) => JSON.stringify(marks.filter((m) => !measuring(m)));
    let interrupted = 0;
    for (const { id } of ofKind(s, "distance")) {
      await set(s, id, { kind: "deviations", upper: 0.125, lower: -0.375 });
      const after = await sheet();
      const was = others(before, id), is = others(after, id), { box } = after.dimensions.get(id)!;
      expect(still(is)).toBe(still(was));
      is.forEach((m, i) => {
        const old = lines(was[i]!), now = lines(m);
        // What is missing of a line lies behind the new number; what is there was there before.
        const on = ([a, b]: Segment, x: number, y: number) => Math.hypot(x - a.x, y - a.y) + Math.hypot(x - b.x, y - b.y) - Math.hypot(b.x - a.x, b.y - a.y) < 1e-6;
        expect(now.filter((l) => !old.some((o) => l.every((p) => on(o, p.x, p.y))))).toEqual([]);
        const gone = old.flatMap(([a, b]) => Array.from({ length: 101 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / 100, y: a.y + ((b.y - a.y) * k) / 100 }))).filter((p) => !now.some((l) => on(l, p.x, p.y)));
        expect(gone.filter((p) => !boxesOverlap(box, { ...p, width: 0, height: 0 }, 1.61))).toEqual([]);
        if (gone.length) interrupted++;
      });
      const findings = (of: SheetScene) => [...of.dimensions].filter(([other]) => other !== id);
      expect(findings(after)).toEqual(findings(before));
      expect(after.dimensions.get(id)!.text).toContain("−0.375");
      s.store.undo();
    }
    expect(interrupted).toBeGreaterThan(0);
  });
});

describe("the number itself", () => {
  it("has its own decimals, and only a diameter says everything about its hole", async () => {
    const s = await created(), { id } = ofKind(s, "distance")[0]!, hole = ofKind(s, "diameter")[0]!;
    await step(s, "drawing.dimension.set", { dimension: id, decimals: 3 });
    expect(now(s, id).decimals).toBe(3);
    await step(s, "drawing.dimension.set", { dimension: id, decimals: null });
    expect(now(s, id)).not.toHaveProperty("decimals");
    expect(await refusal(s, "drawing.dimension.set", { dimension: id, full: true })).toBe("fullKind");
    // New sheets say it from the start.
    expect(hole.full).toBe(true);
    await step(s, "drawing.dimension.set", { dimension: hole.id, full: false });
    expect(now(s, hole.id)).not.toHaveProperty("full");
  });
});

describe("the paper", () => {
  it("has any size it is given, and is turned without a new one", async () => {
    const s = await created();
    await step(s, "drawing.setPaper", { size: { width: 500, height: 350 } });
    expect(sheetOf(s)).toMatchObject({ paper: "custom", landscape: true, size: { width: 500, height: 350 } });
    await step(s, "drawing.setPaper", { landscape: false });
    expect(sheetOf(s)).toMatchObject({ paper: "custom", landscape: false, size: { width: 350, height: 500 } });
    await step(s, "drawing.setPaper", { paper: "ansiB", landscape: true });
    expect(sheetOf(s)).not.toHaveProperty("size");
    expect(await refusal(s, "drawing.setPaper", { paper: "custom" })).toBe("paperSize");
    expect(await refusal(s, "drawing.setPaper", { paper: "A4", size: { width: 300, height: 200 } })).toBe("paperSize");
  });

  it("gets its fields without being laid out again", async () => {
    const s = await created(), { zones: _zones, ...before } = sheetOf(s), had = sheetOf(s).zones === true;
    await step(s, "drawing.setPaper", { zones: !had });
    const { zones, ...after } = sheetOf(s);
    expect(zones === true).toBe(!had);
    expect(after).toEqual(before);
  });

  it("takes any scale from 1000 : 1 to 1 : 1000", async () => {
    const s = await created();
    await step(s, "drawing.setScale", { scale: { paper: 1, model: 3 } });
    expect(sheetOf(s).scale).toEqual({ paper: 1, model: 3 });
    expect(await refusal(s, "drawing.setScale", { scale: { paper: 1, model: 1001 } })).toBe("invalid_params");
  });
});

describe("the title block and the table of changes", () => {
  it("says a general tolerance or a text of its own, the last one given", async () => {
    const s = await created();
    await step(s, "drawing.setTitle", { number: "A-17", mass: true, tolerance: "±0,2" });
    await step(s, "drawing.setTitle", { general: { kind: "iso2768_1989", grade: "m" } });
    expect(sheetOf(s).title).toMatchObject({ number: "A-17", mass: true, general: { kind: "iso2768_1989", grade: "m" } });
    expect(sheetOf(s).title).not.toHaveProperty("tolerance");
    await step(s, "drawing.setTitle", { tolerance: "±0,5" });
    expect(sheetOf(s).title).not.toHaveProperty("general");
  });

  it("takes the state of the drawing from the table once there is one", async () => {
    const s = await created();
    await step(s, "drawing.setTitle", { revision: "3" });
    await step(s, "drawing.revision.add", { text: "Bohrung größer", date: "28.12.2026", name: null });
    expect(drawingIn(s).revisions).toEqual([{ mark: "A", text: "Bohrung größer", date: "28.12.2026" }]);
    expect(sheetOf(s).title).not.toHaveProperty("revision");
    expect(await refusal(s, "drawing.setTitle", { revision: "4" })).toBe("revisionInTable");
    await step(s, "drawing.revision.add", { text: "Fase ergänzt", date: null, name: "M. M." });
    expect(drawingIn(s).revisions![1]).toEqual({ mark: "B", text: "Fase ergänzt", name: "M. M." });
    await step(s, "drawing.revision.set", { row: 1, mark: "Rev-x", date: "29.12.2026", name: null });
    expect(drawingIn(s).revisions![1]).toEqual({ mark: "Rev-x", text: "Fase ergänzt", date: "29.12.2026" });
    expect(await refusal(s, "drawing.revision.add", { text: "Noch eine", date: null, name: null })).toBe("revisionMark");
    expect(await refusal(s, "drawing.revision.set", { row: 1 })).toBe("invalid_params");
    expect(await refusal(s, "drawing.revision.delete", { row: 7 })).toBe("not_found");
    await step(s, "drawing.revision.delete", { row: 1 });
    await step(s, "drawing.revision.delete", { row: 0 });
    expect(drawingIn(s)).not.toHaveProperty("revisions");
  });
});

describe("shapes and pictures", () => {
  it("draws, moves, drags and deletes a shape", async () => {
    const s = await created();
    const { shape } = await step<{ shape: { id: string } }>(s, "drawing.shape.add", { kind: "rectangle", from: { x: 60, y: 80 }, to: { x: 40, y: 50 }, wide: true });
    const shapeNow = () => sheetOf(s).shapes!.find((x) => x.id === shape.id)!;
    const first = shapeNow();
    await step(s, "drawing.shape.set", { shape: shape.id, by: { x: 5, y: -5 } });
    expect(shapeNow()).not.toEqual(first);
    await step(s, "drawing.shape.set", { shape: shape.id, wide: false, dashed: true });
    expect(shapeNow()).toMatchObject({ dashed: true });
    expect(shapeNow()).not.toHaveProperty("wide");
    expect(await refusal(s, "drawing.shape.add", { kind: "circle", from: { x: 9, y: 9 }, to: { x: 9, y: 9 } })).toBe("shapeNoSize");
    expect(await refusal(s, "drawing.shape.delete", { shape: "z99999" })).toBe("not_found");
    await step(s, "drawing.shape.delete", { shape: shape.id });
    expect(sheetOf(s)).not.toHaveProperty("shapes");
  });

  it("puts a picture inside the frame, says when it was rendered, and keeps its proportions", async () => {
    const s = await created(), pictures = new SurfacePictures(s.model.meshes, { decode: (_f, { width, height }) => Promise.resolve({ width, height, rgba: new Uint8Array(width * height * 4) }) });
    Object.defineProperty(s.model, "surfacePictures", { value: pictures });
    const taken = await pictures.take((await asFile(checker(32))).bytes);
    if (!taken.ok) throw new Error(taken.code);
    expect(await refusal(s, "drawing.picture.add", { picture: "0".repeat(64) })).toBe("not_found");
    const { picture } = await step<{ picture: { id: string } }>(s, "drawing.picture.add", { picture: taken.picture.checksum, middle: { x: 1999, y: 1999 }, made: "2026-12-28" });
    const { at, made } = sheetOf(s).pictures![0]!;
    expect(at.x).toBeGreaterThan(20);
    expect(at.x).toBeLessThan(420);
    expect(made).toBe("2026-12-28");
    await step(s, "drawing.picture.set", { picture: picture.id, width: 30 });
    expect(sheetOf(s).pictures![0]!.width).toBe(30);
    await step(s, "drawing.picture.delete", { picture: picture.id });
    expect(sheetOf(s)).not.toHaveProperty("pictures");
  });
});

describe("a calculation that does not end", () => {
  /** From a side of the part to a hole: the engine has to say where that is. */
  const row = (s: Runs) => {
    const hole = ofKind(s, "diameter")[0]!;
    return { view: hole.view, refs: [{ kind: "extent", axis: "x", end: "low" }, hole.a], axis: "horizontal", place: { kind: "row", side: "below", row: 6 } };
  };

  it("makes nothing, whether it is cancelled or fails", async () => {
    const s = await created(), params = row(s);
    for (const code of ["cancelled", "engine_crashed"] as const) {
      s.engine.control.fail.set("drawing.anchors", () => commandError(code, 1));
      await refusal(s, "drawing.dimension.addChain", params);
    }
    s.engine.control.fail.clear();
    const { dimensions } = await step<{ dimensions: DrawingDimension[] }>(s, "drawing.dimension.addChain", params);
    expect(dimensions).toHaveLength(1);
  });

  it("makes nothing when the document changed meanwhile", async () => {
    const s = await created();
    await step(s, "drawing.rename", { name: "Anders" });
    s.engine.control.hold.add("drawing.anchors");
    const running = s.commands.run("drawing.dimension.addBaseline", { id: drawingIn(s).id, ...row(s) });
    await expect.poll(() => s.engine.held.length).toBeGreaterThan(0);
    s.store.undo();
    const changed = s.store.getSnapshot();
    s.engine.control.hold.clear();
    s.engine.release();
    expect(await running).toMatchObject({ ok: false, error: { code: "busy" } });
    expect(s.store.getSnapshot()).toBe(changed);
  });
});
