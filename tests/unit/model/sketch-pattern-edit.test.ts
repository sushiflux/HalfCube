// Editing a pattern after it was made (model/sketch-modify/pattern-edit.ts), through the editor and the real module registry: the count grows and
// shrinks with the copies of the places that stay keeping their ids, a changed spacing or angle moves the copies where they are, places are switched off
// and on again, formulas stay formulas, what depends on a copy that goes goes with it, the limit of the sketch is kept, and every change is ONE undo step.
import { beforeEach, describe, expect, it } from "vitest";
import { addParameter } from "../../../app/src/document/parameters.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { Dimension, SketchData, SketchPattern } from "../../../app/src/document/types.ts";
import { editedValues, patternOfElement, patternPlaces } from "../../../app/src/model/sketch-modify/pattern-edit.ts";
import { modifyIds, modifyModule } from "../../../app/src/model/sketch-modify-registry.ts";
import type { EditOutcome } from "../../../app/src/model/editors.ts";
import { deg, mm, openWith, type Opened } from "./copy-fixture.ts";

const line = (id: string, p1: string, p2: string) => ({ id, p1, p2, construction: false });

/** A rectangle l1..l4 (points p1..p4) from (0, 0) to (10, 5), a free point p9 (the centre of circular patterns) and a circle c1 around it. */
const base = (): SketchData => ({
  points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }, { id: "p3", x: 10, y: 5 }, { id: "p4", x: 0, y: 5 }, { id: "p9", x: 50, y: 50 }],
  lines: [line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1")],
  circles: [],
  constraints: [],
});

let s: Opened;
beforeEach(async () => {
  s = await openWith(base());
});

const RECT = ["l1", "l2", "l3", "l4"];
const edit = (input: Record<string, unknown>): Promise<EditOutcome> =>
  (s.editor as unknown as { modify(id: string, input: unknown): Promise<EditOutcome> }).modify("pattern-edit", { pattern: pattern().id, ...input });
const pattern = (sk: SketchData = s.now()): SketchPattern => sk.patterns![0]!;
const copiesOf = (p: SketchPattern, index: number[]): string[] => p.instances.find((i) => i.index.join(",") === index.join(","))!.copies;
const pointOf = (sk: SketchData, id: string) => sk.points.find((p) => p.id === id)!;
/** Where the first copy of l1 starts: the x coordinate of its first point. */
const startX = (sk: SketchData, index: number[]): number => pointOf(sk, sk.lines.find((l) => l.id === copiesOf(pattern(sk), index)[0])!.p1).x;

async function rectangular(count1: number, extra: Record<string, unknown> = {}): Promise<void> {
  const out = await s.editor.addShape("pattern", { kind: "rectangular", sources: RECT, count1, spacing1: mm(20), ...extra } as never);
  expect(out).toEqual({ ok: true });
}

describe("the module", () => {
  it("is registered under its file name, has no step of its own and offers a command", () => {
    expect(modifyIds).toContain("pattern-edit");
    const m = modifyModule("pattern-edit")!;
    expect(m.step).toBeUndefined();
    expect(m.command).toBeDefined();
  });
});

describe("a count that grows and shrinks", () => {
  it("3, then 5, then 2 places: the places that stay keep their copies, the new ones are made like the first time and join the pattern's step", async () => {
    await rectangular(3);
    const first = pattern();
    const keep1 = copiesOf(first, [1, 0]);
    const keep2 = copiesOf(first, [2, 0]);

    expect(await edit({ count1: 5 })).toEqual({ ok: true });
    const five = s.now();
    expect(pattern(five).count1).toBe(5);
    expect(pattern(five).instances.map((i) => i.index)).toEqual([[1, 0], [2, 0], [3, 0], [4, 0]]);
    // The places that were there keep their copies, the new ones have four new lines each, at their image.
    expect(copiesOf(pattern(five), [1, 0])).toEqual(keep1);
    expect(copiesOf(pattern(five), [2, 0])).toEqual(keep2);
    expect(new Set([...keep1, ...keep2]).size).toBe(8);
    const fresh = [...copiesOf(pattern(five), [3, 0]), ...copiesOf(pattern(five), [4, 0])];
    expect(fresh).toHaveLength(8);
    expect(fresh.some((id) => keep1.includes(id) || keep2.includes(id))).toBe(false);
    expect(five.lines).toHaveLength(4 + 16);
    expect(startX(five, [3, 0])).toBe(60);
    expect(startX(five, [4, 0])).toBe(80);
    // Every new element is a member of the step that made the pattern: nothing is left loose in the timeline.
    const covered = new Set(five.steps!.flatMap((st) => st.members));
    const everyCopy = pattern(five).instances.flatMap((i) => i.copies.flatMap((c) => [c, five.lines.find((l) => l.id === c)!.p1, five.lines.find((l) => l.id === c)!.p2]));
    expect(everyCopy.filter((id) => !covered.has(id))).toEqual([]);
    expect(five.steps!.filter((st) => st.kind === "pattern")).toHaveLength(1);

    expect(await edit({ count1: 2 })).toEqual({ ok: true });
    const two = s.now();
    expect(pattern(two).instances).toEqual([{ index: [1, 0], copies: keep1 }]);
    expect(two.lines.map((l) => l.id)).toEqual([...RECT, ...keep1]);
    expect(two.points).toHaveLength(5 + 4);
    // What went is gone from the step, too.
    const members = two.steps!.flatMap((st) => st.members);
    expect(members.filter((id) => fresh.includes(id) || keep2.includes(id))).toEqual([]);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
  });

  it("each change is ONE undo step", async () => {
    await rectangular(3);
    const afterCreate = s.store.getSnapshot();
    expect(await edit({ count1: 5 })).toEqual({ ok: true });
    const afterFive = s.store.getSnapshot();
    expect(await edit({ count1: 2 })).toEqual({ ok: true });
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(afterFive);
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(afterCreate);
  });

  it("an edit that changes nothing makes no undo step", async () => {
    await rectangular(3);
    const before = s.store.getSnapshot();
    expect(await edit({ count1: 3, spacing1: mm(20), suppressed: [] })).toEqual({ ok: true });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("a second direction can be added and taken away again", async () => {
    await rectangular(2, { direction1: deg(30) });
    expect(pattern().count2).toBeUndefined();
    expect(pattern().direction2).toBeUndefined();
    expect(await edit({ count2: 3 })).toEqual({ ok: true });
    const rows = pattern();
    // Made like the shape makes them: a quarter turn on from the first direction, the spacing of the first.
    expect(rows).toMatchObject({ count2: 3, direction2: { value: 120, unit: "deg" }, spacing2: { value: 20, unit: "mm" } });
    expect(rows.instances.map((i) => i.index.join(","))).toEqual(["0,1", "0,2", "1,0", "1,1", "1,2"]);
    expect(await edit({ count2: 1 })).toEqual({ ok: true });
    expect(pattern()).not.toHaveProperty("count2");
    expect(pattern()).not.toHaveProperty("direction2");
    expect(pattern()).not.toHaveProperty("spacing2");
    expect(pattern().instances.map((i) => i.index.join(","))).toEqual(["1,0"]);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
  });
});

describe("a value that changes", () => {
  it("moves the copies where they are: the same ids, laid at the new image of their source", async () => {
    await rectangular(3);
    const before = s.now();
    expect(await edit({ spacing1: mm(35) })).toEqual({ ok: true });
    const after = s.now();
    expect(pattern(after).instances.map((i) => i.copies)).toEqual(pattern(before).instances.map((i) => i.copies));
    expect(after.lines.map((l) => l.id)).toEqual(before.lines.map((l) => l.id));
    expect(startX(after, [1, 0])).toBe(35);
    expect(startX(after, [2, 0])).toBe(70);
  });

  it("the angle of a circular pattern turns the copies and keeps their ids", async () => {
    const out = await s.editor.addShape("pattern", { kind: "circular", sources: ["l1"], count1: 4, center: { snap: "p9" } });
    expect(out).toEqual({ ok: true });
    const before = s.now();
    expect(pattern(before).angle).toEqual(deg(360));
    expect(await edit({ angle: deg(90) })).toEqual({ ok: true });
    const after = s.now();
    expect(pattern(after).instances.map((i) => i.copies)).toEqual(pattern(before).instances.map((i) => i.copies));
    // 90 degrees over three steps: 30 degrees apart (the last copy at 90), about the centre p9.
    const [c1] = copiesOf(pattern(after), [1]);
    const p = pointOf(after, after.lines.find((l) => l.id === c1)!.p1);
    const r = Math.hypot(0 - 50, 0 - 50);
    expect(Math.hypot(p.x - 50, p.y - 50)).toBeCloseTo(r, 9);
    expect(Math.atan2(p.y - 50, p.x - 50) - Math.atan2(0 - 50, 0 - 50)).toBeCloseTo(Math.PI / 6, 9);
  });

  it("a circular pattern grows and shrinks like a rectangular one", async () => {
    await s.editor.addShape("pattern", { kind: "circular", sources: ["l1"], count1: 3, center: { snap: "p9" } });
    const keep = pattern().instances.map((i) => i.copies);
    expect(await edit({ count1: 5 })).toEqual({ ok: true });
    expect(pattern().instances.map((i) => i.index)).toEqual([[1], [2], [3], [4]]);
    expect(pattern().instances.slice(0, 2).map((i) => i.copies)).toEqual(keep);
    // Five round: 72 degrees apart; the kept copies moved to their new place.
    const [c1] = copiesOf(pattern(), [1]);
    const p = pointOf(s.now(), s.now().lines.find((l) => l.id === c1)!.p1);
    expect(Math.atan2(p.y - 50, p.x - 50) - Math.atan2(0 - 50, 0 - 50)).toBeCloseTo((2 * Math.PI) / 5, 9);
    expect(await edit({ count1: 2 })).toEqual({ ok: true });
    expect(pattern().instances.map((i) => i.index)).toEqual([[1]]);
  });
});

describe("formulas", () => {
  beforeEach(() => {
    addParameter(s.store, "Abstand", "5");
    addParameter(s.store, "Winkel", "0°", "angle");
  });

  it("a value that is not part of the edit stays the formula it is, and so does the second direction that follows the first", async () => {
    await rectangular(2, {
      count2: 2,
      direction1: { value: 0, unit: "deg", expression: "Winkel" },
      spacing1: { value: 15, unit: "mm", expression: "Abstand * 3" },
    });
    expect(await edit({ count1: 4 })).toEqual({ ok: true });
    expect(pattern()).toMatchObject({
      count1: 4,
      direction1: { value: 0, unit: "deg", expression: "Winkel" },
      spacing1: { value: 15, unit: "mm", expression: "Abstand * 3" },
      direction2: { value: 90, unit: "deg", expression: "(Winkel) + 90" },
      spacing2: { value: 15, unit: "mm", expression: "Abstand * 3" },
    });
  });

  it("a new formula is kept as text, and the second direction follows it as the shape makes it", async () => {
    await rectangular(2, { count2: 2, direction1: { value: 0, unit: "deg", expression: "Winkel" }, spacing1: mm(15) });
    expect(await edit({ direction1: { value: 10, unit: "deg", expression: "Winkel + 10" } })).toEqual({ ok: true });
    expect(pattern()).toMatchObject({ direction1: { value: 10, expression: "Winkel + 10" }, direction2: { value: 100, expression: "(Winkel + 10) + 90" } });
    // A plain number takes the formula of the second direction away with it.
    expect(await edit({ direction1: deg(20) })).toEqual({ ok: true });
    expect(pattern().direction2).toEqual(deg(110));
  });

  it("a second direction that was given of its own stays as it is", async () => {
    await rectangular(2, { count2: 2, direction1: deg(0), direction2: deg(45), spacing2: mm(7) });
    expect(await edit({ direction1: deg(20) })).toEqual({ ok: true });
    expect(pattern()).toMatchObject({ direction1: deg(20), direction2: deg(45), spacing2: mm(7) });
  });

  it("the new count stands next to the formulas without touching them (the same objects)", async () => {
    await rectangular(2, { spacing1: { value: 15, unit: "mm", expression: "Abstand * 3" } });
    const before = pattern().spacing1;
    expect(await edit({ count1: 3 })).toEqual({ ok: true });
    expect(pattern().spacing1).toEqual(before);
  });
});

describe("places switched off and on", () => {
  beforeEach(async () => {
    await rectangular(4);
  });

  it("switching a place off is deleting its copy: the instance stays, without copies, and its elements and what hangs on them go", async () => {
    const before = s.now();
    const gone = copiesOf(pattern(before), [2, 0]);
    expect(await s.editor.addConstraint("horizontal", [gone[0]!])).toEqual({ ok: true });
    expect(await edit({ suppressed: [[2, 0]] })).toEqual({ ok: true });
    const after = s.now();
    expect(pattern(after).instances).toEqual([
      { index: [1, 0], copies: copiesOf(pattern(before), [1, 0]) },
      { index: [2, 0], copies: [], suppressed: true },
      { index: [3, 0], copies: copiesOf(pattern(before), [3, 0]) },
    ]);
    expect(after.lines.map((l) => l.id)).toEqual(before.lines.map((l) => l.id).filter((id) => !gone.includes(id)));
    expect(after.points).toHaveLength(before.points.length - 4);
    expect(after.constraints.filter((c) => c.kind === "horizontal")).toEqual([]);
  });

  it("switching it on again makes new copies with new ids, at the place", async () => {
    const original = copiesOf(pattern(), [2, 0]);
    await edit({ suppressed: [[2, 0]] });
    expect(await edit({ suppressed: [] })).toEqual({ ok: true });
    const after = s.now();
    const again = copiesOf(pattern(after), [2, 0]);
    expect(again).toHaveLength(4);
    expect(again.some((id) => original.includes(id))).toBe(false);
    expect(pattern(after).instances[1]).not.toHaveProperty("suppressed");
    expect(startX(after, [2, 0])).toBe(40);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
    // The new copies are members of the pattern's step.
    const covered = new Set(after.steps!.flatMap((st) => st.members));
    expect(again.every((id) => covered.has(id))).toBe(true);
  });

  it("a place that stays off stays as it is, and a new place can be made off at once", async () => {
    await edit({ suppressed: [[1, 0]] });
    const off = pattern().instances[0]!;
    expect(await edit({ count1: 5 })).toEqual({ ok: true });
    expect(pattern().instances[0]).toBe(pattern().instances[0]);
    expect(pattern().instances[0]).toEqual(off);
    expect(pattern().instances).toHaveLength(4);
    expect(await edit({ count1: 6, suppressed: [[1, 0], [5, 0]] })).toEqual({ ok: true });
    expect(pattern().instances.at(-1)).toEqual({ index: [5, 0], copies: [], suppressed: true });
    expect(s.now().lines).toHaveLength(4 + 4 * 3);
  });

  it("refuses a place the pattern does not have, and the sources' own place", async () => {
    const before = s.store.getSnapshot();
    expect(await edit({ suppressed: [[7, 0]] })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await edit({ suppressed: [[0, 0]] })).toMatchObject({ ok: false, reason: "invalid" });
    expect(s.store.getSnapshot()).toBe(before);
  });
});

describe("what depends on a copy that goes", () => {
  it("a dimension on it goes with it; one that a formula uses refuses the whole edit", async () => {
    await s.editor.addShape("circle", { center: { x: 100, y: 100 }, diameter: mm(10) });
    const circle = s.now().circles[0]!.id;
    await s.editor.addShape("pattern", { kind: "rectangular", sources: [circle], count1: 3, spacing1: mm(20) });
    const copy = copiesOf(pattern(), [2, 0])[0]!;
    // The copy's diameter is a dimension, and another dimension is a formula of it.
    expect(await s.editor.addDimension("diameter", [copy], mm(10), { x: 0, y: 0 })).toEqual({ ok: true });
    const dimension = (on: string): Dimension => s.now().constraints.find((c): c is Dimension => "driving" in c && c.refs.includes(on))!;
    expect(dimension(copy).refs).toEqual([copy]);
    expect(await edit({ count1: 2 })).toEqual({ ok: true });
    // The dimension of the source (made with the circle) stays; the one on the copy is gone.
    expect(s.now().constraints.map((c) => c.refs)).toEqual([[circle]]);

    // With a formula that uses it, the edit is refused and nothing changes.
    await edit({ count1: 3 });
    const copy2 = copiesOf(pattern(), [2, 0])[0]!;
    await s.editor.addDimension("diameter", [copy2], mm(10), { x: 0, y: 0 });
    const name = `d${dimension(copy2).number}`;
    await s.editor.addShape("circle", { center: { x: 300, y: 0 }, diameter: { value: 20, unit: "mm", expression: `${name} * 2` } });
    const before = s.store.getSnapshot();
    expect(await edit({ count1: 2 })).toMatchObject({ ok: false, reason: "invalid", binding: { kind: "inUse" } });
    expect(s.store.getSnapshot()).toBe(before);
  });
});

describe("the limit of the sketch", () => {
  it("is checked before any increase and refuses with the numbers; nothing is changed", async () => {
    await s.editor.addShape("line", { a: { x: 100, y: 0 }, b: { x: 110, y: 0 } });
    const source = s.now().lines.at(-1)!.id;
    // A line copies 2 points of 2 values: 4 values per place, far below the copied values of a sketch (25000), so the most places of a
    // pattern (500) bind.
    expect(await s.editor.addShape("pattern", { kind: "rectangular", sources: [source], count1: 200, spacing1: mm(1) })).toEqual({ ok: true });
    const before = s.store.getSnapshot();
    const refused = await edit({ count1: 501 });
    expect(refused).toMatchObject({ ok: false, reason: "invalid", code: "patternTooMany", params: { max: 500, got: 501 } });
    expect(s.store.getSnapshot()).toBe(before);
    expect(await edit({ count1: 500 })).toEqual({ ok: true });
    // Places that are off still count as places.
    expect(await edit({ count1: 501, suppressed: [[1, 0], [2, 0]] })).toMatchObject({ ok: false, code: "patternTooMany" });
  });

  it("the counts the shape knows: too few, too many, a circular angle", async () => {
    await rectangular(3);
    expect(await edit({ count1: 1 })).toMatchObject({ ok: false, code: "patternTooFew" });
    expect(await edit({ count1: 501 })).toMatchObject({ ok: false, code: "patternTooMany", params: { max: 500, got: 501 } });
    await s.editor.addShape("pattern", { kind: "circular", sources: ["p9"], count1: 3, center: { x: 0, y: 0 } });
    const circular = s.now().patterns!.at(-1)!;
    const modify = (input: Record<string, unknown>) =>
      (s.editor as unknown as { modify(id: string, input: unknown): Promise<EditOutcome> }).modify("pattern-edit", { pattern: circular.id, ...input });
    expect(await modify({ angle: deg(400) })).toMatchObject({ ok: false, code: "patternAngleRange" });
    expect(await modify({ spacing1: mm(5) })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await edit({ pattern: "m99", count1: 4 })).toMatchObject({ ok: false, reason: "invalid" });
  });
});

describe("the maths the tool shares", () => {
  it("editedValues: the second direction is made, kept and dropped by the count", async () => {
    await rectangular(2, { direction1: deg(10) });
    const p = pattern();
    expect(editedValues(p, { count2: 2 })).toMatchObject({ count2: 2, direction2: deg(100), spacing2: mm(20) });
    expect(editedValues(p, {})).not.toHaveProperty("direction2");
    expect(editedValues(p, { spacing1: mm(5) }).spacing1).toEqual(mm(5));
    expect(editedValues(p, {}).spacing1).toBe(p.spacing1);
  });

  it("patternPlaces: the places of the stored values are the instances the shape made", async () => {
    await rectangular(3, { count2: 2, direction1: deg(10) });
    const p = pattern();
    expect(patternPlaces(editedValues(p, {}), null).map((l) => l.index.join(","))).toEqual(p.instances.map((i) => i.index.join(",")));
  });

  it("patternOfElement: a source, a copy and a point of either find the pattern; an element in none does not", async () => {
    await rectangular(2);
    const sk = s.now();
    const copy = copiesOf(pattern(sk), [1, 0])[0]!;
    expect(patternOfElement(sk, "l2")?.id).toBe(pattern(sk).id);
    expect(patternOfElement(sk, copy)?.id).toBe(pattern(sk).id);
    expect(patternOfElement(sk, "p1")?.id).toBe(pattern(sk).id);
    expect(patternOfElement(sk, sk.lines.find((l) => l.id === copy)!.p2)?.id).toBe(pattern(sk).id);
    expect(patternOfElement(sk, "p9")).toBeNull();
  });
});
