// The commands for tolerance frames, datum letters and surface signs (commands/builtin-drawing-symbols.ts) on a stand-in engine: one undo step each, the document stays
// valid, refusals say why and change nothing, and the finished sheet shows the signs and carries each as a block of its own in the DXF.
import { describe, expect, it } from "vitest";
import type { DrawingSheet } from "../../../app/src/document/types.ts";
import { writeSheetDxf } from "../../../app/src/drawing/dxf/sheet/write.ts";
import { frameOf } from "../../../app/src/drawing/frames.ts";
import { entryOf } from "../../../app/src/drawing/requests.ts";
import type { DrawingCalloutSpot, DrawingSymbol } from "../../../app/src/engine/generated/protocol.ts";
import { readSheet } from "../drawing/dxf-sheet-reader.ts";
import { drawingModel } from "../drawing/fake-drawing-engine.ts";
import { refusal, step } from "./drawing-steps.ts";
import { okResult } from "./helpers.ts";

async function bracket() {
  const s = drawingModel("bracket");
  okResult(await s.commands.run("drawing.create", {}));
  const sheet = (): DrawingSheet => s.store.getSnapshot().drawings![0]!.sheets[0]!;
  const built = async () => {
    const drawing = s.store.getSnapshot().drawings![0]!;
    const { input, pages } = await s.service.sheetAhead(drawing, sheet());
    return { input, scene: pages[0]! };
  };
  const view = sheet().views.find((v) => v.kind === "front")!;
  const { input, scene } = await built();
  const found = frameOf(input, scene, view.id)!.whole!.lines.find((l) => l.visible && l.class === "sharp" && l.curve.kind === "line")!;
  const body = input.answers.bodies.find((_, i) => i === found.entry)!;
  const spot: DrawingCalloutSpot = { kind: "edge", at: { body: body.body, ...(body.path.length ? { path: [...body.path] } : {}) }, edge: found.name };
  expect(entryOf(spot.at, input.answers.bodies)).toBe(found.entry);
  const add = (more: Record<string, unknown>) => step<{ symbol: DrawingSymbol }>(s, "drawing.symbol.add", { view: view.id, spot, share: 0.5, to: { x: 9, y: -9 }, ...more });
  return { ...s, view, spot, add, built, sheet };
}

describe("drawing.symbol.add", () => {
  it("adds a frame, a datum with the next free letter and a surface sign, each as one step, with how far the line reaches", async () => {
    const s = await bracket();
    const frame = (await s.add({ kind: "frame", sign: "flatness", value: 0.05 })).symbol;
    expect(frame).toMatchObject({ kind: "frame", sign: "flatness", value: 0.05, share: 0.5, view: s.view.id });
    expect(frame.was).toBeGreaterThan(0);
    expect((await s.add({ kind: "datum" })).symbol).toMatchObject({ kind: "datum", letter: "A" });
    expect((await s.add({ kind: "datum" })).symbol).toMatchObject({ kind: "datum", letter: "B" });
    expect((await s.add({ kind: "surface", parameter: "Ra", value: 3.2 })).symbol).toMatchObject({ kind: "surface", process: "any", parameter: "Ra", value: 3.2 });
    expect((await s.add({ kind: "surface", text: " geschliffen ", process: "removed", older: true })).symbol).toMatchObject({ text: "geschliffen", process: "removed", older: true });
    const { scene } = await s.built();
    expect([...scene.symbols!.values()].map((x) => x.state)).toEqual(["ok", "ok", "ok", "ok", "ok"]);
    expect(scene.warnings.filter((w) => w.kind.startsWith("symbol"))).toEqual([]);
  });

  it("refuses what says too little, what belongs to another kind and a line the view does not show", async () => {
    const s = await bracket();
    const base = { view: s.view.id, spot: s.spot, share: 0.5, to: { x: 9, y: -9 } };
    const refused = (more: Record<string, unknown>) => refusal(s, "drawing.symbol.add", { ...base, ...more });
    expect(await refused({ kind: "frame", value: 0.1 })).toBe("invalid_params");
    expect(await refused({ kind: "frame", sign: "flatness" })).toBe("invalid_params");
    expect(await refused({ kind: "surface" })).toBe("invalid_params");
    expect(await refused({ kind: "surface", parameter: "Ra" })).toBe("invalid_params");
    expect(await refused({ kind: "surface", parameter: "Ra", value: 1, text: "x" })).toBe("invalid_params");
    expect(await refused({ kind: "datum", value: 1 })).toBe("invalid_params");
    expect(await refused({ kind: "frame", sign: "flatness", value: 0 })).toBe("refused");
    expect(await refused({ kind: "datum", letter: "a" })).toBe("refused");
    expect(await refused({ kind: "datum", spot: { ...s.spot, edge: "nothing" } })).toBe("symbolNoLine");
  });
});

describe("drawing.symbol.set, confirm and delete", () => {
  it("changes what a symbol says and where it stands, one step each", async () => {
    const s = await bracket();
    const { id } = (await s.add({ kind: "frame", sign: "flatness", value: 0.05 })).symbol;
    const own = () => s.sheet().symbols!.find((x) => x.id === id)!;
    const set = (more: Record<string, unknown>) => step(s, "drawing.symbol.set", { symbol: id, ...more });
    await set({ sign: "perpendicularity", value: 0.02, round: true, datums: ["A"], axis: true });
    expect(own()).toMatchObject({ sign: "perpendicularity", value: 0.02, round: true, datums: ["A"], axis: true });
    await set({ round: false, datums: [], axis: false });
    expect(own()).not.toHaveProperty("round");
    expect(own()).not.toHaveProperty("datums");
    expect(own()).not.toHaveProperty("axis");
    await set({ to: { x: 20, y: -5 }, share: 0.25 });
    expect(own()).toMatchObject({ to: { x: 20, y: -5 }, share: 0.25 });
    expect(await refusal(s, "drawing.symbol.set", { symbol: id, letter: "A" })).toBe("invalid_params");
    expect(await refusal(s, "drawing.symbol.set", { symbol: "z999", value: 1 })).toBe("not_found");
  });

  it("switches a surface sign between a parameter and a text", async () => {
    const s = await bracket();
    const { id } = (await s.add({ kind: "surface", parameter: "Ra", value: 3.2 })).symbol;
    const own = () => s.sheet().symbols![0]!;
    await step(s, "drawing.symbol.set", { symbol: id, parameter: "Rz" });
    expect(own()).toMatchObject({ parameter: "Rz", value: 3.2 });
    await step(s, "drawing.symbol.set", { symbol: id, text: "gebürstet" });
    expect(own()).toMatchObject({ text: "gebürstet" });
    expect(own()).not.toHaveProperty("parameter");
    expect(own()).not.toHaveProperty("value");
    expect(await refusal(s, "drawing.symbol.set", { symbol: id, parameter: "Ra" })).toBe("invalid_params");
    await step(s, "drawing.symbol.set", { symbol: id, parameter: "Ra", value: 0.8 });
    expect(own()).not.toHaveProperty("text");
  });

  it("shows a changed line until it is confirmed, hangs a sign on another line only when told, and deletes it", async () => {
    const s = await bracket();
    const symbol = (await s.add({ kind: "frame", sign: "flatness", value: 0.05 })).symbol;
    const was = symbol.was!;
    // As if the line had been another length when the frame was put there.
    const doc = s.store.getSnapshot();
    s.store.commit({ ...doc, drawings: [{ ...doc.drawings![0]!, sheets: [{ ...s.sheet(), symbols: [{ ...symbol, was: was + 5 }] }] }] });
    expect((await s.built()).scene.symbols!.get(symbol.id)!.state).toBe("changed");
    await step(s, "drawing.symbol.confirm", { symbol: symbol.id });
    expect(s.sheet().symbols![0]!.was).toBe(was);
    expect((await s.built()).scene.symbols!.get(symbol.id)!.state).toBe("ok");
    await step(s, "drawing.symbol.delete", { symbol: symbol.id });
    expect(s.sheet()).not.toHaveProperty("symbols");
  });
});

describe("the signs in the DXF of the whole sheet", () => {
  it("are a block each, placed where it stands, and count as no dimension", async () => {
    const s = await bracket();
    const plain = writeSheetDxf((await s.built()).scene);
    await s.add({ kind: "frame", sign: "totalRunout", value: 0.1, datums: ["A"] });
    await s.add({ kind: "datum" });
    const written = writeSheetDxf((await s.built()).scene);
    expect(plain.ok && written.ok).toBe(true);
    if (!written.ok || !plain.ok) return;
    expect(written.dimensions).toBe(plain.dimensions);
    const file = readSheet(written.bytes);
    expect([...file.blocks.keys()].filter((n) => n.startsWith("SIGN_"))).toEqual(["SIGN_1", "SIGN_2"]);
    const inserts = file.entities.filter((e) => e.kind === "INSERT");
    expect(inserts).toHaveLength(2);
    const letters = file.blocks.get("SIGN_2")!.entities;
    expect(letters.filter((e) => e.kind === "TEXT" || e.kind === "MTEXT")).toHaveLength(1);
    expect(file.blocks.get("SIGN_1")!.entities.length).toBeGreaterThan(8);
  });
});
