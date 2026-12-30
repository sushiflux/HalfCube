// Where edges and corners lie in a view for a sketch that holds on to them, and when one counts as moved or as gone.
import { describe, expect, it } from "vitest";
import type { DrawingSketchPlace, DrawingSketchRef } from "../../../../app/src/document/types.ts";
import { followRefs, namedRefs, offeredRefs, placeOfShape, samePlace } from "../../../../app/src/drawing/by-hand/sketch-refs.ts";
import { paperView } from "../../../../app/src/drawing/dimension.ts";
import { CHANGED_FROM_MM, type SceneMark } from "../../../../app/src/drawing/types.ts";
import { basisOf } from "../../../../app/src/drawing/viewspace.ts";
import type { DrawingAnchorResult, DrawingShape } from "../../../../app/src/engine/generated/protocol.ts";

const v = (x: number, y: number, z: number) => ({ x, y, z });
const at = (u: number, w: number) => ({ u, v: w });
const top = basisOf("top"), bottom = basisOf("bottom"), front = basisOf("front");
const quarter = (axis: number): DrawingShape => ({ kind: "circle", center: v(0, 0, 5), axis: v(0, 0, axis), radius: 4, start: v(4, 0, 5), end: v(0, 4 * axis, 5) });
const ok = (shape: DrawingShape): DrawingAnchorResult => ({ state: "ok", shape });
const edge = (name: string) => ({ kind: "edge", at: { body: "b1" }, edge: name }) as const;
const ref = (id: string, was: DrawingSketchPlace): DrawingSketchRef => ({ id, anchor: edge(id), was });

describe("where a shape lies in the picture", () => {
  it("an arc runs counter-clockwise from whichever side it is seen", () => {
    const flat = (basis: typeof top, shape: DrawingShape) => {
      const p = placeOfShape(basis, shape);
      if (p?.kind !== "arc") throw new Error("no arc");
      const turn = (p.start.u - p.centre.u) * (p.end.v - p.centre.v) - (p.start.v - p.centre.v) * (p.end.u - p.centre.u);
      expect(turn).toBeCloseTo(16, 9);
      return p;
    };
    expect(flat(top, quarter(1)).start.u).toBeCloseTo(4, 9);
    expect(flat(top, quarter(-1)).end.u).toBeCloseTo(4, 9);
    flat(bottom, quarter(1));
    flat(bottom, quarter(-1));
  });

  it("has no place for what is not seen exactly: a line from its end, a circle from the side, a face", () => {
    expect(placeOfShape(top, { kind: "line", start: v(1, 2, 0), end: v(1, 2, 9) })).toBeNull();
    expect(placeOfShape(front, { kind: "circle", center: v(0, 0, 0), axis: v(0, 0, 1), radius: 3 })).toBeNull();
    expect(placeOfShape(top, { kind: "other" })).toBeNull();
    expect(placeOfShape(top, { kind: "point", at: v(2e6, 0, 0) })).toBeNull();
    expect(placeOfShape(top, { kind: "line", start: v(1, 2, 0), end: v(5, 2, 9) })).toEqual({ kind: "line", a: at(1, 2), b: at(5, 2) });
  });
});

describe("what has become of the references", () => {
  const line: DrawingSketchPlace = { kind: "line", a: at(0, 0), b: at(10, 0) }, circle: DrawingSketchPlace = { kind: "circle", centre: at(0, 0), radius: 3 };
  const lineAt = (y: number, turned = false) => ok({ kind: "line", start: v(turned ? 10 : 0, y, 0), end: v(turned ? 0 : 10, y, 0) });

  it("noise is no movement, and a line told from its other end is the same line", () => {
    const refs = [ref("@edge:r1", line)];
    expect(followRefs(refs, top, [lineAt(CHANGED_FROM_MM / 2)])).toEqual({ state: "same", refs, gone: new Set() });
    expect(followRefs(refs, top, [lineAt(0, true)]).state).toBe("same");
    const moved = followRefs(refs, top, [lineAt(2, true)]);
    expect([moved.state, moved.refs[0]!.was]).toEqual(["moved", { kind: "line", a: at(0, 2), b: at(10, 2) }]);
    expect(samePlace(circle, { ...circle, radius: 3 + 2 * CHANGED_FROM_MM })).toBe(false);
  });

  it("gone, split or of another form is lost, a body that is not built unknown, and the others are measured all the same", () => {
    const refs = [ref("@edge:r1", line), ref("@edge:r2", circle)];
    const after = (second: DrawingAnchorResult) => followRefs(refs, top, [lineAt(2), second]);
    const others: DrawingAnchorResult[] = [{ state: "lost" }, { state: "split", pieces: ["a", "b"] }, ok({ kind: "circle", center: v(0, 0, 0), axis: v(0, 0, 1), radius: 3, start: v(3, 0, 0), end: v(0, 3, 0) }), ok({ kind: "other" })];
    for (const second of others) {
      const { state, gone, refs: now } = after(second);
      expect([state, [...gone], now[1]]).toEqual(["lost", ["@edge:r2"], refs[1]]);
      expect(now[0]!.was).toMatchObject({ a: at(0, 2) });
    }
    expect(after({ state: "notBuilt" }).state).toBe("unknown");
  });
});

describe("what a view offers", () => {
  const stroke = (name: string, more: object = {}, dash?: number[]): SceneMark =>
    ({ kind: "stroke", width: 0.5, curves: [{ kind: "line", start: { x: 0, y: 10 }, end: { x: 10, y: 10 } }], owner: { kind: "line", view: "z1", entry: 0, name, outline: false, ...more }, ...(dash ? { dash } : {}) });

  it("full lines of edges only, each once, and new names go on after the stored ones", () => {
    const marks = [stroke("e1"), stroke("e1"), stroke("e2"), stroke("e3", {}, [1, 1]), stroke("f1", { outline: true }), stroke("f2", { cut: true }), stroke("f3", { broken: true }), stroke("e4", { view: "z2" })];
    const offered = offeredRefs(marks, "z1", [{ body: "b1", path: [], name: "B" }], []);
    expect(offered.map((o) => o.anchor)).toEqual([edge("e1"), edge("e2")]);
    const stored: DrawingSketchRef[] = [{ id: "@edge:rq7", anchor: edge("e1"), was: { kind: "point", at: at(0, 0) } }];
    const shape = ok({ kind: "line", start: v(0, 0, 0), end: v(10, 0, 0) });
    const refs = namedRefs(offered, [shape, shape], top, paperView({ minU: 0, minV: 0, maxU: 10, maxV: 10 }, 0, 0, 1), stored);
    expect(refs.map((r) => [r.id, r.anchor])).toEqual([["@edge:r8", edge("e2")]]);
  });
});
