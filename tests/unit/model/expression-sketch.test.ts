// Formulas in a sketch: a dimension typed as a formula keeps the formula, the dimensions that follow a changed one move with it in
// the same undo step (in this sketch, in other sketches and in the length of an extrusion), and an edit that would break a formula or
// remove a value another one uses is refused with the reason, nothing committed.
import { describe, expect, it } from "vitest";
import { documentScope, dimensionSlotId } from "../../../app/src/document/expression-bindings.ts";
import { parseValueInput } from "../../../app/src/document/expression-input.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, ExtrudeFeature, SketchFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

const mm = (value: number, expression?: string) => ({ value, unit: "mm" as const, ...(expression !== undefined ? { expression } : {}) });
const empty = { points: [], lines: [], circles: [], constraints: [] };
const open = (store: DocumentStore, id = "f1") => SketchEditorImpl.open({ link: solveLink(), store }, id, () => undefined);
const dims = (store: DocumentStore, id = "f1"): Dimension[] => sketchFeature(store.getSnapshot(), id)!.sketch.constraints.filter((c): c is Dimension => "driving" in c);
const dimOf = (store: DocumentStore, name: string): Dimension => dims(store).find((d) => `d${d.number}` === name)!;
const distance = (store: DocumentStore) => (store.getSnapshot().timeline.find((f) => f.type === "extrude") as ExtrudeFeature).distance;

/** A sketch with three circles, diameters d0 = 40, d1 = d0 / 2 and d2 = d1 + 5 mm (the formulas typed the way a field would). */
async function threeCircles(): Promise<{ store: DocumentStore; editor: SketchEditorImpl }> {
  const store = new DocumentStore(document(empty));
  const editor = await open(store);
  const scope = () => documentScope(store.getSnapshot());
  const typed = (text: string) => {
    const r = parseValueInput(text, { kind: "length", sign: "positive", scope: scope(), settings: store.getSnapshot().settings });
    if (!r.ok) throw new Error(`"${text}" does not read`);
    return r.value;
  };
  expect(await editor.addCircle({ x: 0, y: 0 }, mm(40))).toEqual({ ok: true });
  expect(await editor.addCircle({ x: 100, y: 0 }, typed("d0 / 2"))).toEqual({ ok: true });
  expect(await editor.addCircle({ x: 200, y: 0 }, typed("d1 + 5"))).toEqual({ ok: true });
  return { store, editor };
}

describe("a formula typed into a dimension", () => {
  it("is kept with the dimension, and a plain number is not", async () => {
    const { store } = await threeCircles();
    expect(dims(store).map((d) => d.value)).toEqual([mm(40), mm(20, "d0 / 2"), mm(25, "d1 + 5 mm")]);
    expect(documentProblems(store.getSnapshot())).toEqual([]);
  });
  it("makes a dimension that follows when the one it uses changes, all in one undo step", async () => {
    const { store, editor } = await threeCircles();
    const before = store.getSnapshot();
    expect(await editor.setDimension(dimOf(store, "d0").id, mm(100))).toEqual({ ok: true });
    expect(dims(store).map((d) => d.value.value)).toEqual([100, 50, 55]);
    expect(dims(store).map((d) => d.value.expression)).toEqual([undefined, "d0 / 2", "d1 + 5 mm"]);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
    expect(dims(store).map((d) => d.value.value)).toEqual([40, 20, 25]);
  });
  it("moves the length of an extrusion that uses a dimension, in the same step", async () => {
    const { store, editor } = await threeCircles();
    const doc = store.getSnapshot();
    store.commit({ ...doc, timeline: doc.timeline.map((f) => (f.type === "extrude" ? { ...f, distance: mm(25, "d2") } : f)) });
    const before = store.getSnapshot();
    expect(await editor.setDimension(dimOf(store, "d0").id, mm(10))).toEqual({ ok: true });
    expect(distance(store)).toEqual(mm(10, "d2"));
    expect(dims(store).map((d) => d.value.value)).toEqual([10, 5, 10]);
    store.undo();
    expect(store.getSnapshot()).toBe(before);
    expect(distance(store)).toEqual(mm(25, "d2"));
  });
  it("is followed by a dimension of another sketch", async () => {
    const base = document(empty);
    const first = base.timeline[0] as SketchFeature;
    const second: SketchFeature = { ...first, id: "f9", name: "Skizze2" };
    const store = new DocumentStore({ ...base, timeline: [first, second, base.timeline[1]!] });
    const a = await open(store, "f1");
    await a.addCircle({ x: 0, y: 0 }, mm(40));
    await a.finish();
    const b = await open(store, "f9");
    const r = parseValueInput("d0 * 2", { kind: "length", sign: "positive", scope: documentScope(store.getSnapshot()), settings: store.getSnapshot().settings });
    if (!r.ok) throw new Error("should read");
    await b.addCircle({ x: 0, y: 0 }, r.value);
    await b.finish();
    const again = await open(store, "f1");
    expect(await again.setDimension(dims(store, "f1")[0]!.id, mm(30))).toEqual({ ok: true });
    expect(dims(store, "f9")[0]!.value).toEqual(mm(60, "d0 * 2"));
    expect(documentProblems(store.getSnapshot())).toEqual([]);
  });
  it("can be changed to another formula or back to a plain number", async () => {
    const { store, editor } = await threeCircles();
    const d1 = dimOf(store, "d1").id;
    expect(await editor.setDimension(d1, mm(60, "d0 * 1.5"))).toEqual({ ok: true });
    expect(dims(store).map((d) => d.value.value)).toEqual([40, 60, 65]);
    expect(await editor.setDimension(d1, mm(7))).toEqual({ ok: true });
    expect(dimOf(store, "d1").value).toEqual(mm(7));
    expect(dims(store).map((d) => d.value.value)).toEqual([40, 7, 12]);
  });
});

describe("what is refused", () => {
  it("a value that would make another formula fail: nothing is committed, the reason is named", async () => {
    const { store, editor } = await threeCircles();
    // d1 = d0 - 30 would be 10 for d0 = 40; d0 = 20 gives a diameter below 0.
    const d1 = dimOf(store, "d1").id;
    expect(await editor.setDimension(d1, mm(10, "d0 - 30"))).toEqual({ ok: true });
    const before = store.getSnapshot();
    const outcome = await editor.setDimension(dimOf(store, "d0").id, mm(20));
    expect(outcome).toMatchObject({
      ok: false,
      reason: "invalid",
      binding: { kind: "invalid", problems: [{ where: { kind: "dimension", name: "d1", sketch: "Skizze1" }, expression: "d0 - 30", error: { code: "notPositive" } }] },
    });
    expect(store.getSnapshot()).toBe(before);
  });
  it("a loop and an unknown name", async () => {
    const { store, editor } = await threeCircles();
    const before = store.getSnapshot();
    expect(await editor.setDimension(dimOf(store, "d0").id, mm(5, "d2"))).toMatchObject({ ok: false, reason: "invalid", binding: { problems: expect.arrayContaining([expect.objectContaining({ error: expect.objectContaining({ code: "cycle" }) })]) } });
    expect(await editor.setDimension(dimOf(store, "d0").id, mm(5, "d0"))).toMatchObject({ ok: false, reason: "invalid" });
    expect(await editor.setDimension(dimOf(store, "d0").id, mm(5, "d17 + 1 mm"))).toMatchObject({
      ok: false,
      binding: { problems: [{ error: { code: "unknownName" } }] },
    });
    expect(store.getSnapshot()).toBe(before);
  });
  it("removing a dimension that a formula uses, and making it a reference dimension", async () => {
    const { store, editor } = await threeCircles();
    const before = store.getSnapshot();
    const d0 = dimOf(store, "d0").id;
    const circle = sketchFeature(before, "f1")!.sketch.circles[0]!;
    // d0 is the diameter of the first circle: removing the circle takes the dimension with it.
    const removed = await editor.remove([circle.id]);
    expect(removed).toMatchObject({
      ok: false,
      reason: "invalid",
      binding: { kind: "inUse", what: { kind: "dimension", name: "d0", sketch: "Skizze1" }, users: [{ kind: "dimension", name: "d1", sketch: "Skizze1" }] },
    });
    expect(await editor.remove([d0])).toMatchObject({ ok: false, binding: { kind: "inUse" } });
    expect(await editor.setDriving(d0, false)).toMatchObject({ ok: false, binding: { kind: "inUse" } });
    expect(store.getSnapshot()).toBe(before);
  });
  it("lets go together what only uses each other, and the one nothing uses", async () => {
    const { store, editor } = await threeCircles();
    const circles = sketchFeature(store.getSnapshot(), "f1")!.sketch.circles;
    // The last circle's diameter is used by nothing.
    expect(await editor.remove([circles[2]!.id])).toEqual({ ok: true });
    expect(dims(store).map((d) => `d${d.number}`)).toEqual(["d0", "d1"]);
    // The two that use each other go together.
    expect(await editor.remove([circles[0]!.id, circles[1]!.id])).toEqual({ ok: true });
    expect(dims(store)).toEqual([]);
  });
  it("a reference dimension loses the formula it never had and measures only", async () => {
    const { store, editor } = await threeCircles();
    const d2 = dimOf(store, "d2").id;
    expect(await editor.setDriving(d2, false)).toEqual({ ok: true });
    const reference = dims(store).find((d) => d.id === d2)!;
    expect(reference.driving).toBe(false);
    expect(reference.value.expression).toBeUndefined();
    expect(documentProblems(store.getSnapshot())).toEqual([]);
  });
});

describe("names while typing", () => {
  it("the dimension being edited cannot use itself or what uses it", async () => {
    const { store } = await threeCircles();
    const scope = documentScope(store.getSnapshot(), dimensionSlotId("f1", dimOf(store, "d1").id));
    const read = (text: string) => parseValueInput(text, { kind: "length", sign: "positive", scope });
    expect(read("d0 + 1 mm")).toMatchObject({ ok: true });
    expect(read("d2 * 2")).toMatchObject({ ok: false, expression: { code: "cycle" } });
    expect(read("d1 * 2")).toMatchObject({ ok: false, expression: { code: "cycle" } });
  });
});

describe("a signed dimension from a formula", () => {
  it("a distanceX value that is negative keeps its sign (the formula decides), a plain one is turned round as before", async () => {
    const store = new DocumentStore(document(empty));
    const editor = await open(store);
    await editor.addLine({ x: 0, y: 0 }, { x: 10, y: 0 });
    const line = sketchFeature(store.getSnapshot(), "f1")!.sketch;
    const [a, b] = [line.lines[0]!.p1, line.lines[0]!.p2];
    expect(await editor.addDimension("distanceX", [a, b], mm(-4, "-2 mm * 2"), { x: 5, y: 3 })).toEqual({ ok: true });
    expect(await editor.addDimension("distanceX", [a, b], mm(-4), { x: 5, y: 6 })).toEqual({ ok: true });
    const made = dims(store);
    expect(made[0]).toMatchObject({ refs: [a, b], value: mm(-4, "-2 mm * 2") });
    expect(made[1]).toMatchObject({ refs: [b, a], value: mm(4) });
  });
});
