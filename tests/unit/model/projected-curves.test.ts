// The curves a sketch's projections bring in, as the 3D view draws and picks them in a finished sketch (model/projected-curves.ts): a rib and a
// web may run along one, so while one of them is chosen the view shows them and a click names them by their id. Everywhere else a finished sketch
// keeps to its own curves.
import { describe, expect, it } from "vitest";
import type { ProjectedGeometry } from "../../../app/src/engine/generated/protocol.ts";
import type { SketchFeature } from "../../../app/src/document/types.ts";
import { PROJECTED_ENTITY_BASE, projectedCurveOfNumber, projectedCurves, projectedNumberOfId } from "../../../app/src/model/projected-curves.ts";
import { entityNumber, featureSketchData, finishedSketchData } from "../../../app/src/screens/main/view-bridge.ts";
import { chainClick, chainElementOf, entityOfChainRef } from "../../../app/src/steps/common/chain-pick.ts";
import { curvePick, entityOfCurve } from "../../../app/src/steps/wall-common/curves.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";

/** What the projections of a sketch brought in: a line and an ellipse from the projection 0 (source 0), a circle from projection 1, and a face edge (no projection). */
const projected: ProjectedGeometry = {
  points: [
    { id: "@vertex:b2/a", x: 0, y: 0 },
    { id: "@vertex:b2/b", x: 30, y: 10 },
    { id: "@center:b2/e", x: 50, y: 50 },
    { id: "@center:b3/c", x: 80, y: 0 },
    { id: "@vertex:f2:end:p1", x: 0, y: 0 },
    { id: "@vertex:f2:end:p2", x: 60, y: 0 },
  ],
  lines: [
    { id: "@edge:b2/f4:start:t2", p1: "@vertex:b2/a", p2: "@vertex:b2/b", projection: 0, source: 0 },
    { id: "@edge:f2:end:l1", p1: "@vertex:f2:end:p1", p2: "@vertex:f2:end:p2" },
  ],
  circles: [{ id: "@edge:b3/f2:lateral:c1", center: "@center:b3/c", radius: 5, projection: 1, source: 0 }],
  arcs: [],
  ellipses: [{ id: "@edge:b2/f4:start:e1", center: "@center:b2/e", majorAxis: { x: 1, y: 0 }, majorRadius: 8, minorRadius: 4, projection: 0, source: 0 }],
  splines: [
    { id: "@edge:b2/f4:start:n1", degree: 2, poles: [{ x: 0, y: 0 }, { x: 5, y: 8 }, { x: 10, y: 0 }], knots: [0, 1], mults: [3, 3], projection: 0, source: 0 },
    { id: "@edge:b2/f4:start:n2", degree: 2, poles: [{ x: 0, y: 0 }, { x: 5, y: 8 }, { x: 10, y: 0 }], weights: [1, 0.7, 1], knots: [0, 1], mults: [3, 3], projection: 0, source: 0 },
  ],
};

describe("the projected curves of a sketch", () => {
  it("are numbered from the base up, in the order lines, circles, arcs, ellipses, splines; a face edge and a rational spline are left out", () => {
    const curves = projectedCurves(projected);
    expect(curves.map((c) => [c.id, c.number, c.closed])).toEqual([
      ["@edge:b2/f4:start:t2", PROJECTED_ENTITY_BASE, false],
      ["@edge:b3/f2:lateral:c1", PROJECTED_ENTITY_BASE + 1, true],
      ["@edge:b2/f4:start:e1", PROJECTED_ENTITY_BASE + 2, true],
      ["@edge:b2/f4:start:n1", PROJECTED_ENTITY_BASE + 3, false],
    ]);
    expect(projectedCurves(undefined)).toEqual([]);
  });

  it("are found again by number and by id, and no own curve has such a number", () => {
    expect(projectedCurveOfNumber(projected, PROJECTED_ENTITY_BASE + 2)?.id).toBe("@edge:b2/f4:start:e1");
    expect(projectedNumberOfId(projected, "@edge:b2/f4:start:n1")).toBe(PROJECTED_ENTITY_BASE + 3);
    expect(projectedCurveOfNumber(projected, 6)).toBeUndefined();
    expect(projectedCurveOfNumber(projected, PROJECTED_ENTITY_BASE + 9)).toBeUndefined();
    expect(projectedNumberOfId(projected, "@edge:f2:end:l1")).toBeUndefined();
    expect(entityNumber("l999999")).toBeLessThan(PROJECTED_ENTITY_BASE);
  });
});

describe("a finished sketch in the view", () => {
  const doc = faceJoinDocument();
  const sketch = doc.timeline.find((f): f is SketchFeature => f.type === "sketch")!;

  it("draws the projected curves in the line kind projected next to its own curves, only when asked", () => {
    const plain = featureSketchData(sketch);
    const withProjected = featureSketchData(sketch, undefined, projected);
    expect(withProjected.entities).toHaveLength(plain.entities.length + 4);
    expect(withProjected.entities.filter((e) => e.kind === "projected").map((e) => e.id)).toEqual([0, 1, 2, 3].map((k) => PROJECTED_ENTITY_BASE + k));
    expect(plain.entities.every((e) => e.kind !== "projected")).toBe(true);
    // The own curves keep their numbers.
    expect(withProjected.entities.slice(0, plain.entities.length)).toEqual(plain.entities);
  });

  it("takes the projected geometry of the step status of the sketch, and none without the flag", () => {
    const steps = [{ featureId: sketch.id, state: "ok", frame: { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } }, projected }] as never;
    expect(finishedSketchData([sketch], steps).flatMap((s) => s.entities).some((e) => e.kind === "projected")).toBe(false);
    expect(finishedSketchData([sketch], steps, true).flatMap((s) => s.entities).filter((e) => e.kind === "projected")).toHaveLength(4);
  });
});

describe("picking a projected curve for a wall", () => {
  const doc = faceJoinDocument();
  const sketch = doc.timeline.find((f): f is SketchFeature => f.type === "sketch")!;
  const world = { bodies: [], timeline: doc.timeline, projected: (id: string) => (id === sketch.id ? projected : undefined) };
  const click = (k: number) => ({ kind: "sketch", sketchId: sketch.id, entityId: PROJECTED_ENTITY_BASE + k }) as const;

  it("names the curve by its id and says whether it is closed", () => {
    expect(chainElementOf(click(0), world)).toEqual({ geom: { kind: "sketchCurve", sketch: sketch.id, curve: "@edge:b2/f4:start:t2" }, closed: false });
    expect(chainElementOf(click(2), world)).toEqual({ geom: { kind: "sketchCurve", sketch: sketch.id, curve: "@edge:b2/f4:start:e1" }, closed: true });
    expect(curvePick(click(0), world, [])).toEqual({ geom: { kind: "sketchCurve", sketch: sketch.id, curve: "@edge:b2/f4:start:t2" } });
    // A wall needs open curves.
    expect(curvePick(click(1), world, [])).toEqual({ refusal: "closed" });
    expect(curvePick(click(3), world, [])).toMatchObject({ geom: { curve: "@edge:b2/f4:start:n1" } });
  });

  it("is no link for a chain that does not ask for it, and for a number the sketch has no projected curve for", () => {
    const { projected: _off, ...plain } = world;
    expect(chainElementOf(click(0), plain)).toEqual({ refusal: "notUsable" });
    expect(curvePick(click(0), plain, [])).toEqual({ refusal: "notUsable" });
    expect(chainElementOf(click(9), world)).toEqual({ refusal: "notUsable" });
  });

  it("is chosen and taken out again by clicks, and marked in the view by its number", () => {
    const first = chainClick(click(0), world, []);
    expect(first).toEqual({ chain: [{ kind: "sketchCurve", sketch: sketch.id, curve: "@edge:b2/f4:start:t2" }], change: "added" });
    if (!("chain" in first)) throw new Error("not chosen");
    expect(entityOfChainRef(first.chain[0]!, [], world.projected)).toEqual(click(0));
    expect(entityOfCurve(first.chain[0]!, [], world.projected)).toEqual(click(0));
    // Without the projected geometry (or once the sketch no longer projects it) there is nothing to mark.
    expect(entityOfCurve(first.chain[0]!, [])).toBeNull();
    expect(entityOfCurve({ ...first.chain[0]!, curve: "@edge:gone" } as never, [], world.projected)).toBeNull();
    expect(chainClick(click(0), world, first.chain)).toEqual({ chain: [], change: "removed" });
  });
});
