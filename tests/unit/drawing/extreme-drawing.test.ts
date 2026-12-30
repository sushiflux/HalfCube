// Drawings no person would make but a file can hold: a scale that throws the lines far off the paper, a part seen from infinitely far, thousands of places. The sheet
// still comes, can be drawn and written, and says what is missing.
import { expect, it, vi } from "vitest";
import type { Drawing, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { automaticName } from "../../../app/src/drawing/names.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import type { SheetInput, SheetScene } from "../../../app/src/drawing/types.ts";
import { writeSheetPdf } from "../../../app/src/drawing/pdf/write.ts";
import { sheetPath } from "../../../app/src/screens/main/drawing/sheet-paths.ts";
import { drawingModel } from "./fake-drawing-engine.ts";
import { FONTS, storedSheet, worktopAsShown } from "./sheet-helpers.ts";

/** Draws every line the way the screen does and writes the file; both refuse numbers that are none or too large. */
function drawAndWrite(scene: SheetScene): void {
  for (const m of scene.marks) if (m.kind === "stroke") sheetPath(m.curves);
  expect(writeSheetPdf({ scene, title: "", author: "", fonts: FONTS, picture: () => undefined }).bytes.byteLength).toBeGreaterThan(1000);
}

it("a part of metres at 1000:1 leaves out what lies far beyond the paper, and says so for each view", () => {
  const { sheet, input } = storedSheet("worktop", "base", worktopAsShown);
  const scene = buildScene({ ...input, sheet: { ...sheet, scale: { paper: 1000, model: 1 } } });
  drawAndWrite(scene);
  expect(scene.warnings.flatMap((w) => (w.kind === "viewDoubtful" ? [w.view] : []))).toEqual(sheet.views.map((v) => v.id));
  expect(scene.warnings).toContainEqual({ kind: "doesNotFit" });
});

it("a dimension on an arc whose centre lies beyond all measure does not stop the sheet", () => {
  const { sheet, input } = storedSheet("worktop", "base", worktopAsShown);
  const id = sheet.dimensions.find((d) => d.kind === "radius")!.id;
  const answers = new Map(input.answers.anchors);
  const own = structuredClone(answers.get(id)!) as { a: { shape: { center: { x: number }; radius: number } } };
  own.a.shape.center.x = 1e9;
  own.a.shape.radius = 1e9;
  answers.set(id, own as never);
  const changed: SheetInput = { ...input, answers: { ...input.answers, anchors: answers } };
  const scene = buildScene(changed);
  drawAndWrite(scene);
  expect(scene.marks.filter((m) => m.kind === "stroke").length).toBeGreaterThan(30);
});

it("an assembly of 1500 places with 800 dimensions is asked for and drawn within seconds", { timeout: 60_000 }, async () => {
  const s = drawingModel("small-table");
  const doc = structuredClone(s.store.getSnapshot()) as HalfCubeDocument & { occurrences: unknown[]; drawings?: Drawing[]; nextId: number };
  const places = Array.from({ length: 1500 }, (_, i) => `i${1000 + i}`);
  doc.occurrences.push(...places.map((id, i) => ({ id, component: "h1", in: "root", place: { move: { x: i * 10.125, y: 0.3333333, z: 1.7777777 }, turn: { x: 0, y: 0, z: 0, w: 1 } } })));
  const dimensions: Drawing["sheets"][number]["dimensions"] = Array.from({ length: 800 }, (_, i) => ({
    id: `z${20000 + i}`,
    view: "z10002",
    kind: "distance",
    a: { kind: "edge", at: { body: "b1", path: [places[i]!] }, edge: `f1:e${i}` },
    b: { kind: "extent", axis: "x", end: "low" },
    place: { kind: "row", side: "below", row: 0 },
    was: 1,
  }));
  const views: Drawing["sheets"][number]["views"] = [{ id: "z10002", kind: "top", shown: [], omitted: [], sight: [] }];
  doc.drawings = [{ id: "z10000", name: "Blatt", target: { kind: "component", component: "root" }, way: "base", sheets: [{ id: "z10001", paper: "A3", landscape: true, views, dimensions, title: {}, notes: [] }] }];
  doc.nextId = 90_000;
  doc.format = 11;
  s.store.load(doc);
  const start = performance.now();
  s.service.open("z10000");
  await vi.waitFor(() => expect(s.service.getState().phase).toBe("ready"), { timeout: 50_000 });
  // A fifth of a second here; twenty and more while the key of every answer held the whole list of places.
  expect(performance.now() - start).toBeLessThan(5000);
});

it("a step name of very many digits is told from an automatic one at once", () => {
  const automatic = automaticName(["Extrusion{n}", "{n}. Skizze"]);
  expect([automatic("Extrusion 3", "f1"), automatic("Extrusion3 2", "f1"), automatic("2. Skizze 3", "f1"), automatic("Extrusion3a", "f1")]).toEqual([true, true, true, false]);
  const start = performance.now();
  expect(automatic(`Extrusion${"1".repeat(60_000)}x`, "f1")).toBe(false);
  expect(performance.now() - start).toBeLessThan(500);
});
