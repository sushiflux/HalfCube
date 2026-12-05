// Deleting in a pattern (the removal hook of model/sketch-shapes/pattern.ts): a deleted copy suppresses its whole instance and the other
// copies of that instance go with it; the pattern stays. A pattern falls only with a source or its centre. Run through the editor with the
// real shape registry, so the hook that is registered is the one tested.
import { beforeEach, describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { removeElements } from "../../../app/src/model/sketch-removal.ts";
import { removalHooks } from "../../../app/src/model/sketch-shape-registry.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

const line = (id: string, p1: string, p2: string) => ({ id, p1, p2, construction: false });

/** A rectangle l1..l4 (points p1..p4) in a sketch with a tied-to-nothing point p9 as the centre of circular patterns. */
const base = (): SketchData => ({
  points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }, { id: "p3", x: 10, y: 5 }, { id: "p4", x: 0, y: 5 }, { id: "p9", x: 50, y: 50 }],
  lines: [line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1")],
  circles: [],
  constraints: [],
});

async function open() {
  const store = new DocumentStore(document(base()));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined);
  const now = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  return { editor, now };
}

let s: Awaited<ReturnType<typeof open>>;
let before: SketchData;
beforeEach(async () => {
  s = await open();
  // Three rectangles: the sources and two instances, each of four lines.
  await s.editor.addShape("pattern", { kind: "rectangular", sources: ["l1", "l2", "l3", "l4"], count1: 3, spacing1: { value: 20, unit: "mm" } });
  before = s.now();
});

const instance = (sk: SketchData, i: number) => sk.patterns![0]!.instances[i]!;

describe("the removal hook of a pattern", () => {
  it("is registered once, for the kind pattern", () => {
    expect(Object.keys(removalHooks)).toContain("pattern");
  });

  it("deleting one copy suppresses its instance, takes the other copies of it and their points, and keeps the pattern and the other instance", async () => {
    const [victim] = instance(before, 0).copies;
    const gone = new Set(instance(before, 0).copies);
    const gonePoints = new Set(before.lines.filter((l) => gone.has(l.id)).flatMap((l) => [l.p1, l.p2]));
    expect(gonePoints.size).toBe(4);
    expect(await s.editor.remove([victim!])).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.patterns).toHaveLength(1);
    expect(instance(sk, 0)).toEqual({ index: [1, 0], copies: [], suppressed: true });
    expect(instance(sk, 1)).toEqual(instance(before, 1));
    expect(sk.lines.map((l) => l.id)).toEqual(["l1", "l2", "l3", "l4", ...instance(before, 1).copies]);
    expect(sk.points.some((p) => gonePoints.has(p.id))).toBe(false);
    expect(sk.points).toHaveLength(before.points.length - 4);
    // The steps lost the ids of what is gone.
    expect(sk.steps!.flatMap((st) => st.members).filter((m) => gone.has(m) || gonePoints.has(m))).toEqual([]);
  });

  it("deleting a point of a copy does the same (the line goes with its point, and with it the instance)", async () => {
    const copy = before.lines.find((l) => l.id === instance(before, 1).copies[2])!;
    expect(await s.editor.remove([copy.p1])).toEqual({ ok: true });
    const sk = s.now();
    expect(instance(sk, 1)).toEqual({ index: [2, 0], copies: [], suppressed: true });
    expect(instance(sk, 0)).toEqual(instance(before, 0));
    expect(sk.lines).toHaveLength(8);
  });

  it("deleting a copy of an instance that is suppressed already changes nothing more, and every instance can be suppressed", async () => {
    await s.editor.remove([instance(before, 0).copies[0]!]);
    await s.editor.remove([instance(before, 1).copies[0]!]);
    const sk = s.now();
    expect(sk.patterns![0]!.instances).toEqual([{ index: [1, 0], copies: [], suppressed: true }, { index: [2, 0], copies: [], suppressed: true }]);
    expect(sk.lines.map((l) => l.id)).toEqual(["l1", "l2", "l3", "l4"]);
    expect(sk.points).toHaveLength(5);
  });

  it("deleting a source takes the pattern; the copies stay as ordinary elements", async () => {
    expect(await s.editor.remove(["l1"])).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.patterns).toBeUndefined();
    expect("patterns" in sk).toBe(false);
    // The source line went with its points l4, l2 keep theirs; the copies are all still there.
    expect(sk.lines.filter((l) => instance(before, 0).copies.includes(l.id))).toHaveLength(4);
    expect(sk.lines.filter((l) => instance(before, 1).copies.includes(l.id))).toHaveLength(4);
  });

  it("deleting the centre of a circular pattern takes the pattern", async () => {
    await s.editor.addShape("pattern", { kind: "circular", sources: ["l1"], count1: 3, center: { snap: "p9" } });
    const sk0 = s.now();
    const circular = sk0.patterns!.find((p) => p.kind === "circular")!;
    expect(circular.center).toBe("p9");
    await s.editor.remove(["p9"]);
    const sk = s.now();
    expect(sk.patterns!.map((p) => p.id)).toEqual([before.patterns![0]!.id]);
  });

  it("a pattern whose copy is deleted with the same call as its source is simply removed", () => {
    const sk = removeElements(before, new Set(["l1", instance(before, 0).copies[0]!]), removalHooks);
    expect(sk.patterns).toBeUndefined();
  });

  it("keeps a constraint of the user on a copy that stays, and drops it with a copy that goes", async () => {
    const stays = instance(before, 1).copies[0]!;
    const goes = instance(before, 0).copies[1]!;
    await s.editor.addConstraint("horizontal", [stays]);
    await s.editor.addConstraint("horizontal", [goes]);
    await s.editor.remove([goes]);
    const sk = s.now();
    expect(sk.constraints.map((c) => c.refs)).toEqual([[stays]]);
  });

  it("is stable: a sketch that was removed from once is not changed by removing nothing", () => {
    expect(removeElements(before, new Set(["zz"]), removalHooks)).toBe(before);
  });
});
