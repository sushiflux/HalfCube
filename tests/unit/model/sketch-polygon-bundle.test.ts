// The polygon of the shape tools is ONE constraint of the kind polygon: the circle, then the sides in chain order. What it means for the
// rest of the application: the document and the engine's reading rules accept it for every variant and size, deleting any of its references takes
// the whole polygon constraint away (never a half of it, as the single constraints of older polygons could be left), and deleting the constraint
// itself leaves the geometry as it is. A polygon in the old form (pointOnCurve per corner, equal between neighbours) stays valid.
import { describe, expect, it } from "vitest";
import { bundleBreak } from "../../../app/src/document/constraint-rules.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { Quantity, SketchData } from "../../../app/src/document/types.ts";
import { removeElements } from "../../../app/src/model/sketch-removal.ts";
import { removalHooks } from "../../../app/src/model/sketch-shape-registry.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { openWith } from "./copy-fixture.ts";

const mm = (value: number): Quantity => ({ value, unit: "mm" });

async function polygon(sides: number, mode: "inner" | "outer" = "inner") {
  const s = await openWith({ points: [], lines: [], circles: [], constraints: [] });
  expect(await s.editor.addShape("polygon", { mode, sides, center: { x: 0, y: 0 }, diameter: mm(40) })).toEqual({ ok: true });
  const sketch = s.now();
  const bundle = sketch.constraints.find((c) => c.kind === "polygon")!;
  return { ...s, sketch, bundle };
}

describe("the polygon the shape tools make", () => {
  it("is a polygon constraint that the reading rules accept, for every variant and size", async () => {
    for (const [sides, mode] of [[3, "inner"], [6, "inner"], [5, "outer"], [100, "inner"]] as const) {
      const { sketch, bundle, store } = await polygon(sides, mode);
      expect(bundleBreak(sketch, "polygon", bundle.refs)).toBeNull();
      expect(bundle.refs).toHaveLength(sides + 1);
      expect(documentProblems(store.getSnapshot())).toEqual([]);
    }
  });

  it("makes the polygon, one symbol: the constraint is a member of the polygon step", async () => {
    const { sketch, bundle } = await polygon(6);
    expect(sketch.steps).toHaveLength(1);
    expect(sketch.steps![0]!.kind).toBe("polygon");
    expect(sketch.steps![0]!.members).toContain(bundle.id);
  });
});

describe("deleting what a polygon is made of", () => {
  it("a side that is deleted takes the whole polygon constraint with it, and the other sides stay as plain lines", async () => {
    const { sketch, bundle, editor, now } = await polygon(6);
    const [side] = bundle.refs.slice(1);
    expect(await editor.remove([side!])).toEqual({ ok: true });
    const after = now();
    expect(after.constraints.some((c) => c.kind === "polygon")).toBe(false);
    // Nothing of the old halves is left behind: no pointOnCurve of a corner, no equal between sides.
    expect(after.constraints.filter((c) => c.kind === "pointOnCurve" || c.kind === "equal")).toEqual([]);
    expect(after.lines.map((l) => l.id)).toEqual(sketch.lines.map((l) => l.id).filter((id) => id !== side));
    // The step lost the constraint too.
    expect(after.steps!.flatMap((st) => st.members)).not.toContain(bundle.id);
  });

  it("the helper circle that is deleted takes it too", async () => {
    const { bundle, editor, now } = await polygon(5);
    expect(await editor.remove([bundle.refs[0]!])).toEqual({ ok: true });
    expect(now().constraints.some((c) => c.kind === "polygon")).toBe(false);
    expect(now().lines).toHaveLength(5);
  });

  it("a corner that is deleted takes the two sides on it and so the polygon", async () => {
    const { sketch, bundle } = await polygon(4);
    const corner = sketch.lines[0]!.p1;
    const after = removeElements(sketch, new Set([corner]), removalHooks);
    expect(after.constraints.some((c) => c.id === bundle.id)).toBe(false);
    expect(after.lines.length).toBe(2);
  });

  it("deleting the polygon constraint itself leaves every line and the circle where they are", async () => {
    const { sketch, bundle, editor, now } = await polygon(6);
    expect(await editor.remove([bundle.id])).toEqual({ ok: true });
    const after = now();
    expect(after.constraints.some((c) => c.kind === "polygon")).toBe(false);
    expect(after.lines).toEqual(sketch.lines);
    expect(after.circles).toEqual(sketch.circles);
  });
});

describe("a polygon in the old form", () => {
  it("stays a valid document and keeps its single constraints (deleting a side removes only the ones that name it)", () => {
    const sketch: SketchData = {
      points: [
        { id: "p1", x: 0, y: 0 },
        { id: "p2", x: 10, y: 0 },
        { id: "p3", x: 5, y: 8 },
        { id: "p4", x: 5, y: 3 },
      ],
      lines: [
        { id: "l1", p1: "p1", p2: "p2", construction: false },
        { id: "l2", p1: "p2", p2: "p3", construction: false },
        { id: "l3", p1: "p3", p2: "p1", construction: false },
      ],
      circles: [{ id: "c1", center: "p4", radius: 5, construction: true }],
      constraints: [
        { id: "k1", kind: "pointOnCurve", refs: ["p1", "c1"] },
        { id: "k2", kind: "pointOnCurve", refs: ["p2", "c1"] },
        { id: "k3", kind: "pointOnCurve", refs: ["p3", "c1"] },
        { id: "k4", kind: "equal", refs: ["l1", "l2"] },
        { id: "k5", kind: "equal", refs: ["l2", "l3"] },
      ],
    };
    expect(documentProblems(document(sketch))).toEqual([]);
    // Only k4 (equal l1 l2) names the deleted side: the corners p1 and p2 stay (other sides use them), so their pointOnCurve stay too. This is the
    // half a polygon constraint never leaves.
    expect(removeElements(sketch, new Set(["l1"]), removalHooks).constraints.map((c) => c.id)).toEqual(["k1", "k2", "k3", "k5"]);
  });
});
