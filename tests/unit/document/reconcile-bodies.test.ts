// KindRules.reconcileBodies: after expression values settle, the bodies a step makes follow its values (a pattern with one body per copy).
// settleExpressions is where the hook is called; the document store runs it inside every commit (the store's own end-to-end case is in
// tests/unit/steps/pattern.test.ts, through the parameter command).
import { describe, expect, it } from "vitest";
import { settleExpressions } from "../../../app/src/document/expression-bindings.ts";
import { PATTERN_MAX_COPIES } from "../../../app/src/document/kinds/pattern.ts";
import { kindRules } from "../../../app/src/document/kinds/index.ts";
import { reconcileCopyBodies } from "../../../app/src/document/kinds/reconcile.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument, PatternFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";

/** The sample pattern (3 places, bodies b2 and b3) with the count as a formula of the parameter N (a length of `n` mm: the count is n). */
function patternDoc(n: number, patch: Partial<PatternFeature> = {}): HalfCubeDocument {
  const doc = KIND_SAMPLES.pattern();
  return {
    ...doc,
    parameters: [{ id: "q1", name: "N", value: { value: n, unit: "mm" } }],
    timeline: doc.timeline.map((f) => (f.type === "pattern" ? ({ ...f, count1: { value: 3, expression: "N / 1 mm" }, ...patch }) : f)),
  };
}

const madeBy = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies).filter((b) => b.createdBy === "f10");
const settled = (doc: HalfCubeDocument, newId?: () => string): HalfCubeDocument => {
  const result = settleExpressions(doc, newId);
  if (!result.ok) throw new Error("should settle");
  return result.doc;
};

describe("reconcileBodies of the pattern", () => {
  it("is a rule of the kinds that make one body per copy (pattern, mirror) and of no other", () => {
    expect(Object.hasOwn(kindRules("pattern")!, "reconcileBodies")).toBe(true);
    expect(Object.hasOwn(kindRules("mirror")!, "reconcileBodies")).toBe(true);
    expect(Object.hasOwn(kindRules("extrude")!, "reconcileBodies")).toBe(false);
    expect(Object.hasOwn(kindRules("box")!, "reconcileBodies")).toBe(false);
  });

  it("adds a record per new copy after the last one, named like the others with the next number, visible, and raises the document's counter", () => {
    const before = patternDoc(5);
    expect(madeBy(before).map((b) => b.id)).toEqual(["b2", "b3"]);
    const after = settled(before);
    const bodies = madeBy(after);
    // 5 places: 4 copies; the first two keep their records.
    expect(bodies).toHaveLength(4);
    expect(bodies.slice(0, 2)).toEqual(madeBy(before));
    expect(bodies.slice(2).map((b) => b.name)).toEqual(["Körper4", "Körper5"]);
    expect(bodies.slice(2).every((b) => b.visible && b.createdBy === "f10")).toBe(true);
    // Fresh ids, none of them in use before; the counter is past them.
    const ids = after.components.flatMap((c) => c.bodies).map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(after.nextId).toBeGreaterThan(Math.max(...bodies.map((b) => Number(b.id.slice(1)))));
    expect(documentProblems(after)).toEqual([]);
  });

  it("takes the ids from the caller when it gives them (the store's counter), and keeps the order of the list", () => {
    let n = 40;
    const after = settled(patternDoc(4), () => `b${n++}`);
    expect(madeBy(after).map((b) => b.id)).toEqual(["b2", "b3", "b40"]);
    expect(n).toBe(41);
  });

  it("skips an id the document uses already", () => {
    const doc = patternDoc(4);
    const used = { ...doc, nextId: 4, components: [{ ...doc.components[0]!, bodies: [...doc.components[0]!.bodies, { id: "b4", name: "Körper9", createdBy: "f1", visible: true }] }] };
    const bodies = madeBy(settled(used));
    expect(bodies).toHaveLength(3);
    expect(bodies[2]!.id).not.toBe("b4");
  });

  it("removes the trailing records when the count shrinks, and the first body stays", () => {
    const grown = settled(patternDoc(5));
    const shrunk = settled({ ...grown, parameters: [{ id: "q1", name: "N", value: { value: 3, unit: "mm" } }] });
    expect(madeBy(shrunk).map((b) => b.id)).toEqual(madeBy(grown).slice(0, 2).map((b) => b.id));
    expect(madeBy(shrunk)[0]!.id).toBe("b2");
    expect(documentProblems(shrunk)).toEqual([]);
  });

  it("leaves a join, a cut and an intersect alone: they make no bodies", () => {
    for (const operation of ["join", "cut", "intersect"] as const) {
      const doc = patternDoc(5, { operation, body: "b1", moreTargets: undefined });
      const after = settled(doc);
      expect(after.components).toEqual(doc.components);
    }
  });

  it("returns the same document when the records fit already, and when nothing changed", () => {
    const fits = settled(patternDoc(5));
    expect(settled(fits)).toBe(fits);
    const plain = KIND_SAMPLES.pattern();
    expect(settleExpressions(plain)).toMatchObject({ ok: true, doc: plain });
  });

  it("a formula that gives 1 leaves no copy: the records go, the document stays valid, and come back with the next count", () => {
    const one = settled(patternDoc(1));
    expect(madeBy(one)).toEqual([]);
    expect(documentProblems(one)).toEqual([]);
    const grown = settled({ ...one, parameters: [{ id: "q1", name: "N", value: { value: 3, unit: "mm" } }] });
    expect(madeBy(grown)).toHaveLength(2);
    expect(grown.timeline.find((f) => f.id === "f10")).toMatchObject({ body: madeBy(grown)[0]!.id });
    expect(documentProblems(grown)).toEqual([]);
  });

  it("refuses a formula that gives more copies than a pattern may make, with the limit", () => {
    const many = patternDoc(PATTERN_MAX_COPIES + 5);
    expect(settleExpressions(many)).toMatchObject({ ok: false, problems: [{ error: { code: "countTooLarge", args: { value: String(PATTERN_MAX_COPIES + 5), max: 1000 } } }] });
  });

  it("is not asked for a step without a record to anchor to (nothing listed)", () => {
    const doc = patternDoc(5);
    const bare = { ...doc, components: [{ ...doc.components[0]!, bodies: doc.components[0]!.bodies.filter((b) => b.createdBy !== "f10") }] };
    expect(reconcileCopyBodies(bare, { id: "f10" }, ["1.0:b1", "2.0:b1", "3.0:b1", "4.0:b1"], null, () => "b99")).toBe(bare);
    expect(reconcileCopyBodies(doc, { id: "f10" }, [], null, () => "b99")).toBe(doc);
  });
});

describe("the records follow their copies, not their positions", () => {
  it("a record whose key comes again keeps it; without matching previous keys the records are taken by position", () => {
    const doc = patternDoc(3);
    const keys = ["1.0:b1", "2.0:b1"];
    // Place 1 goes, places 2 and 3 stay or come: b3 (place 2) becomes the first record, place 3 gets a new one.
    const moved = reconcileCopyBodies(doc, { id: "f10" }, ["2.0:b1", "3.0:b1"], keys, () => "b50");
    expect(madeBy(moved).map((b) => b.id)).toEqual(["b3", "b50"]);
    // The same keys: the same document.
    expect(reconcileCopyBodies(doc, { id: "f10" }, keys, keys, () => "b50")).toBe(doc);
    // Previous keys that do not fit the records listed: by position.
    expect(madeBy(reconcileCopyBodies(doc, { id: "f10" }, ["2.0:b1", "3.0:b1", "4.0:b1"], ["1.0:b1"], () => "b51")).map((b) => b.id)).toEqual(["b2", "b3", "b51"]);
  });
});

describe("the store runs it inside the commit", () => {
  it("a change of the parameter is one undo step with the records, and the store's ids are never handed out twice", () => {
    const store = new DocumentStore(patternDoc(3));
    const before = store.getSnapshot();
    const asked = { ...before, parameters: [{ id: "q1", name: "N", value: { value: 6, unit: "mm" as const } }] };
    const committed = store.commit(asked);
    expect(madeBy(committed)).toHaveLength(5);
    const next = store.newId("b");
    expect(committed.components.flatMap((c) => c.bodies).map((b) => b.id)).not.toContain(next);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
  });
});
