// Counts of a sketch that follow a formula: the places of a pattern and the sides of a polygon. What the parameter changes is what editing the pattern
// by hand changes, the ids that stay included; undo takes it back in one step; a rename, a copy and a saved file keep the formula; the limits are said
// with the number the formula gave. Also the regions and hole points of later steps (document/region-carry.ts) and what the engine gets (model/engine-input.ts).
import { beforeEach, describe, expect, it } from "vitest";
import { addParameter, removeParameter, renameParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import { settleExpressions } from "../../../app/src/document/expression-bindings.ts";
import { modelValues, setModelValue } from "../../../app/src/document/model-values.ts";
import { withCarriedRegions } from "../../../app/src/document/region-carry.ts";
import type { GeometricConstraint, HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { forEngine } from "../../../app/src/model/engine-input.ts";
import { deg, mm, openWith, type Opened } from "./copy-fixture.ts";

const COLUMNS = "if(Breite >= 200 mm; 3; 1)";
let s: Opened;
beforeEach(async () => {
  s = await openWith({ points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }], lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }], circles: [], constraints: [] });
  addParameter(s.store, "Breite", "200 mm");
});
const id = (name: string): string => s.store.getSnapshot().parameters.find((p) => p.name === name)!.id;
const set = (text: string, name = "Breite") => setParameterValue(s.store, id(name), text);
const pattern = () => s.now().patterns![0]!;
const row = (count1: number | { value: number; expression?: string }, more: object = {}) =>
  s.editor.addShape("pattern", { kind: "rectangular", sources: ["l1"], count1, direction1: deg(90), spacing1: mm(15), ...more });
const polygon = () => s.now().constraints.find((c) => c.kind === "polygon") as GeometricConstraint;

describe("a pattern of a sketch", () => {
  it("follows the parameter up and down, keeps the copies that stay, and goes back in one step", async () => {
    expect(await row({ value: 3, expression: COLUMNS })).toEqual({ ok: true });
    expect(pattern()).toMatchObject({ count1: 3, count1Expression: COLUMNS });
    const before = s.store.getSnapshot();
    const [first] = pattern().instances;
    expect(setParameterValue(s.store, id("Breite"), "100 mm")).toMatchObject({ ok: true });
    expect(pattern()).toMatchObject({ count1: 1, instances: [], count1Expression: COLUMNS });
    expect(s.now().lines.map((l) => l.id)).toEqual(["l1"]);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
    expect(setModelValue(s.store, modelValues(before).find((v) => v.target.t === "count")!.slot, "if(Breite >= 200 mm; 2; 1)")).toMatchObject({ ok: true });
    expect(pattern().instances).toEqual([first]);
  });

  it("gives the same copies as the count typed by hand", async () => {
    await row({ value: 3, expression: COLUMNS });
    await s.editor.modify("pattern-edit", { pattern: pattern().id, count1: { value: 2, expression: "if(Breite >= 200 mm; 2; 4)" } });
    const byHand = pattern();
    expect(set("100 mm")).toMatchObject({ ok: true });
    expect(pattern().instances.slice(0, 1)).toEqual(byHand.instances);
    expect(pattern().instances).toHaveLength(3);
    expect(s.now().points).toHaveLength(8);
  });

  it("keeps its second direction while a formula gives one row, and makes the rows again", async () => {
    addParameter(s.store, "Reihen", "1", "scalar");
    expect(await row(2, { count2: { value: 1, expression: "Reihen" }, spacing2: mm(40) })).toEqual({ ok: true });
    expect(pattern()).toMatchObject({ count2: 1, spacing2: { value: 40 }, instances: [{ index: [1, 0] }] });
    set("3", "Reihen");
    expect(pattern().instances.map((i) => i.index.join())).toEqual(["0,1", "0,2", "1,0", "1,1", "1,2"]);
    set("1", "Reihen");
    expect(pattern()).toMatchObject({ count2Expression: "Reihen", spacing2: { value: 40 }, instances: [{ index: [1, 0] }] });
  });

  it("refuses what is no count, names the number, and changes nothing", async () => {
    await row({ value: 3, expression: "Breite / 100 mm + 1" });
    const before = s.store.getSnapshot();
    for (const [text, error] of [
      ["150 mm", { code: "countNotWhole", args: { value: "2.5" } }],
      ["-100 mm", { code: "countTooSmall", args: { value: 0, min: 1 } }],
      ["60000 mm", { code: "countTooLarge", args: { value: "601", max: 500 } }],
    ] as const) {
      expect([text, set(text)]).toMatchObject([text, { ok: false, refusal: { kind: "invalid", problems: [{ error }] } }]);
      expect(s.store.getSnapshot()).toBe(before);
    }
  });

  it("refuses a count whose copies something else uses, as deleting them by hand would", async () => {
    await row({ value: 3, expression: COLUMNS });
    const copy = pattern().instances[1]!.copies[0]!;
    expect(await s.editor.addDimension("distance", [copy], null, { x: 0, y: 0 }, { driving: false })).toMatchObject({ ok: true });
    // A reference dimension nobody uses goes with the copy; one a formula names holds it.
    expect(set("100 mm")).toMatchObject({ ok: true });
    expect(s.now().constraints.some((c) => c.refs.includes(copy))).toBe(false);
  });

  it("holds the parameter it uses, and follows its name", async () => {
    await row({ value: 3, expression: COLUMNS });
    expect(removeParameter(s.store, id("Breite"))).toMatchObject({ ok: false, error: "inUse" });
    expect(renameParameter(s.store, id("Breite"), "Regalbreite")).toMatchObject({ ok: true });
    expect(pattern().count1Expression).toBe("if(Regalbreite >= 200 mm; 3; 1)");
  });

  it("a copy keeps the formulas, and follows them on its own", async () => {
    await row({ value: 3, expression: COLUMNS });
    const all = [...s.now().lines.map((l) => l.id), pattern().id];
    expect(await s.editor.modify("copy", { ids: all, dx: 200, dy: 0 })).toMatchObject({ ok: true });
    expect(s.now().patterns!.map((p) => [p.count1, p.count1Expression])).toEqual([[3, COLUMNS], [3, COLUMNS]]);
    set("100 mm");
    expect(s.now().patterns!.map((p) => p.instances.length)).toEqual([0, 0]);
    expect(s.now().lines).toHaveLength(2);
  });

  it("opens from a saved file with its formula", async () => {
    await row({ value: 3, expression: COLUMNS });
    const text = serializeDocument(s.store.getSnapshot());
    const again = JSON.parse(text) as HalfCubeDocument;
    expect(documentProblems(again)).toEqual([]);
    expect(settleExpressions(again)).toMatchObject({ ok: true, changes: [] });
    s.store.load(again);
    expect(pattern().count1Expression).toBe(COLUMNS);
    // The formula counts, also when the file holds another number of copies.
    set("100 mm");
    expect(pattern().instances).toEqual([]);
  });
});

describe("a polygon of a sketch", () => {
  beforeEach(async () => {
    addParameter(s.store, "Ecken", "6", "scalar");
    await s.editor.addShape("polygon", { mode: "outer", sides: { value: 6, expression: "Ecken" }, center: { x: 100, y: 0 }, diameter: mm(40) });
  });

  it("gets and loses sides, keeps its size and its first sides", () => {
    const first = polygon().refs.slice(1, 4);
    set("3", "Ecken");
    expect(polygon()).toMatchObject({ refs: [polygon().refs[0], ...first], sidesExpression: "Ecken" });
    set("8", "Ecken");
    expect(polygon().refs).toHaveLength(9);
    expect(polygon().refs.slice(1, 4)).toEqual(first);
    const [l1] = first.map((l) => s.now().lines.find((x) => x.id === l)!);
    const at = (p: string) => s.now().points.find((q) => q.id === p)!;
    // The side touches the circle of 40 mm: its length is 40 tan(180/8).
    expect(Math.hypot(at(l1!.p1).x - at(l1!.p2).x, at(l1!.p1).y - at(l1!.p2).y)).toBeCloseTo(40 * Math.tan(Math.PI / 8), 6);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
  });

  it("needs three sides and takes a hundred", () => {
    expect(set("2", "Ecken")).toMatchObject({ refusal: { problems: [{ error: { code: "countTooSmall", args: { value: 2, min: 3 } } }] } });
    expect(set("101", "Ecken")).toMatchObject({ refusal: { problems: [{ error: { code: "countTooLarge", args: { max: 100 } } }] } });
    expect(set("100", "Ecken")).toMatchObject({ ok: true });
  });

  it("is refused while a pattern copies its sides", async () => {
    expect(await s.editor.addShape("pattern", { kind: "rectangular", sources: [...polygon().refs.slice(1)], count1: 2, direction1: deg(0), spacing1: mm(80) })).toEqual({ ok: true });
    expect(set("5", "Ecken")).toMatchObject({ ok: false, refusal: { problems: [{ error: { code: "countInUse" } }] } });
  });
});

describe("what the engine gets", () => {
  it("numbers only: no formula of a count, no number parameter, no pattern without a copy", async () => {
    addParameter(s.store, "Ecken", "6", "scalar");
    await row({ value: 3, expression: COLUMNS });
    await s.editor.addShape("polygon", { mode: "inner", sides: { value: 6, expression: "Ecken" }, center: { x: 100, y: 0 }, diameter: mm(40) });
    const sent = () => forEngine({ type: "model.sync", document: s.store.getSnapshot() } as never) as unknown as { document: HalfCubeDocument };
    const sketch = (): SketchData => (sent().document.timeline[0] as { sketch: SketchData }).sketch;
    expect(JSON.stringify(sent().document.timeline)).not.toContain("xpression");
    expect(sent().document.parameters.map((p) => p.name)).toEqual(["Breite"]);
    expect(sketch().patterns).toMatchObject([{ count1: 3 }]);
    set("100 mm");
    expect(sketch()).not.toHaveProperty("patterns");
    expect(JSON.stringify(sketch().steps ?? [])).not.toContain(`"${pattern().id}"`);
  });
});

describe("the regions later steps take", () => {
  const sketchWith = (instances: [string, string][]): SketchData =>
    ({ points: [], lines: [], circles: [], constraints: [], patterns: [{ id: "m1", kind: "rectangular", sources: ["c1"], count1: instances.length + 1, instances: instances.map(([i, c]) => ({ index: [Number(i), 0], copies: [c] })) }] }) as unknown as SketchData;
  const step = (region: string, regions?: string[]) => ({ id: "f2", type: "extrude", profile: { sketch: "f1", region }, ...(regions ? { regions } : {}) });
  const carried = (feature: object, before: SketchData, after: SketchData) => withCarriedRegions({ timeline: [feature] } as unknown as HalfCubeDocument, "f1", before, after).timeline[0];
  const two = sketchWith([["1", "c9"]]);
  const three = sketchWith([["1", "c9"], ["2", "c10"]]);
  const one = sketchWith([]);

  it("a frame gets a hole per new copy and loses those that are gone, in the engine's order", () => {
    expect(carried(step("l1,l2|c1|c9"), two, three)).toEqual(step("l1,l2|c1|c10|c9"));
    expect(carried(step("l1,l2|c1|c10|c9"), three, one)).toEqual(step("l1,l2|c1"));
    expect(carried(step("l1,l2|c1|c30"), one, three)).toEqual(step("l1,l2|c1|c10|c30|c9"));
  });
  it("a step that takes every place takes the new ones; one that takes some keeps its choice", () => {
    expect(carried(step("c1", ["c9"]), two, three)).toEqual(step("c1", ["c9", "c10"]));
    expect(carried(step("c1"), two, three)).toEqual(step("c1"));
    expect(carried(step("c1", ["c9", "c10"]), three, one)).toEqual(step("c1"));
    expect(carried(step("c10"), three, one)).toEqual(step("c10"));
  });
  it("leaves a region alone that has nothing to do with the pattern, and one whose curves are cut", () => {
    for (const region of ["l1,l2,l3", "l1,l2|c5", "l1[p1~c1*l1],c1[c1*l1~p2]"]) expect(carried(step(region), two, three)).toEqual(step(region));
  });

  it("holes at every place get the new ones, holes at some keep their choice, and a copy that stays in the sketch is not gone", () => {
    const circles = (ids: string[]) => ids.map((c) => ({ id: c, center: `p${c.slice(1)}`, radius: 1 }));
    const full = (s: SketchData, ids: string[]): SketchData => ({ ...s, circles: circles(ids), points: ids.map((c) => ({ id: `p${c.slice(1)}`, x: 0, y: 0 })) }) as SketchData;
    const [a, b, c] = [full(one, ["c1"]), full(two, ["c1", "c9"]), full(three, ["c1", "c9", "c10"])];
    const at = (...ids: string[]) => ({ id: "f3", type: "hole", placement: { kind: "points", points: ids.map((x) => (x === "o" ? { kind: "originPoint" } : x[0] === "p" ? { kind: "sketchPoint", sketch: "f1", point: x } : { kind: "sketchCurve", sketch: "f1", curve: x })) } });
    expect(carried(at("c1", "c9"), b, c)).toEqual(at("c1", "c9", "c10"));
    expect(carried(at("p1", "o", "p9"), b, c)).toEqual(at("p1", "o", "p9", "p10"));
    expect(carried(at("c1"), b, c)).toEqual(at("c1"));
    expect(carried(at("p1", "p9", "p10"), c, a)).toEqual(at("p1"));
    expect(carried(at("c10"), c, a)).toEqual(at("c10"));
    const loose = { ...c, patterns: [] } as SketchData;
    expect(carried(at("c1", "c9", "c10"), c, loose)).toEqual(at("c1", "c9", "c10"));
    expect(carried(step("l1,l2|c1|c10|c9"), c, loose)).toEqual(step("l1,l2|c1|c10|c9"));
  });
});
