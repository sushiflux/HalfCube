// The geometry of the offset (model/offset-math.ts): which curves hang together as a chain, which side a point is on, and where the copies lie
// (exactly, since the solver keeps them at the distance from that start) or why they cannot be made.
import { describe, expect, it } from "vitest";
import { findChain, planOffset, sideTowards, type CopyPlan, type OffsetGeometry } from "../../../app/src/model/offset-math.ts";
import { Invalid } from "../../../app/src/model/sketch-shape.ts";

const pts = (list: [string, number, number][]) => list.map(([id, x, y]) => ({ id, x, y }));
const line = (id: string, p1: string, p2: string, construction = false) => ({ id, p1, p2, construction });

/** A 20 x 10 rectangle l1 (bottom), l2 (right), l3 (top), l4 (left), counter-clockwise, sharing its corners. */
function rectangle(): OffsetGeometry {
  return {
    points: pts([["p1", 0, 0], ["p2", 20, 0], ["p3", 20, 10], ["p4", 0, 10]]),
    lines: [line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1")],
    circles: [],
  };
}

/** A slot: lines y = -5 and y = 5 from x 0 to 20, the half circles about (20, 0) and (0, 0), all joints tangent, counter-clockwise. */
function slot(): OffsetGeometry {
  return {
    points: pts([["a", 0, -5], ["b", 20, -5], ["c", 20, 5], ["e", 0, 5], ["mr", 20, 0], ["ml", 0, 0]]),
    lines: [line("bottom", "a", "b"), line("top", "c", "e")],
    circles: [],
    arcs: [
      { id: "right", center: "mr", start: "b", end: "c", construction: false },
      { id: "left", center: "ml", start: "e", end: "a", construction: false },
    ],
  };
}

const at = (p: { at: readonly [number, number] }): [number, number] => [Number(p.at[0].toFixed(9)) + 0, Number(p.at[1].toFixed(9)) + 0];
const lineOf = (c: CopyPlan | undefined) => {
  if (c?.kind !== "line") throw new Error("not a line copy");
  return c;
};
const arcOf = (c: CopyPlan | undefined) => {
  if (c?.kind !== "arc") throw new Error("not an arc copy");
  return c;
};

describe("the chain", () => {
  it("takes every curve that hangs on the clicked one, walked from it, and closes where it started", () => {
    const chain = findChain(rectangle(), "l3", true);
    expect(chain.closed).toBe(true);
    expect(chain.links.map((l) => l.id)).toEqual(["l3", "l4", "l1", "l2"]);
    expect(chain.links.every((l) => !l.reversed)).toBe(true);
    expect(chain.start).toBe(0);
  });

  it("is the clicked curve alone when the switch is off", () => {
    const chain = findChain(rectangle(), "l2", false);
    expect(chain).toMatchObject({ closed: false, start: 0 });
    expect(chain.links.map((l) => l.id)).toEqual(["l2"]);
  });

  it("stays open where the chain ends, with the clicked curve in the middle", () => {
    const geo: OffsetGeometry = { points: pts([["p0", 0, 0], ["p1", 20, 0], ["p2", 30, 10]]), lines: [line("s1", "p0", "p1"), line("s2", "p1", "p2")], circles: [] };
    const chain = findChain(geo, "s2", true);
    expect(chain.closed).toBe(false);
    expect(chain.links.map((l) => l.id)).toEqual(["s1", "s2"]);
    expect(chain.start).toBe(1);
  });

  it("walks a curve drawn the other way round backwards and says so", () => {
    const geo: OffsetGeometry = { points: pts([["a", 0, 0], ["b", 10, 0], ["c", 10, 10]]), lines: [line("l1", "a", "b"), line("l2", "c", "b")], circles: [] };
    const chain = findChain(geo, "l1", true);
    expect(chain.links.map((l) => [l.id, l.reversed])).toEqual([["l1", false], ["l2", true]]);
    // Clicked the other way round, the clicked curve runs forwards and l1 is the one met at its end.
    const back = findChain(geo, "l2", true);
    expect(back.links.map((l) => [l.id, l.reversed])).toEqual([["l2", false], ["l1", true]]);
  });

  it("follows points that are joined by a coincident constraint, and leaves a construction line alone", () => {
    const geo: OffsetGeometry = {
      points: pts([["a", 0, 0], ["b", 10, 0], ["b2", 10, 0], ["c", 10, 10], ["d", 20, 0]]),
      lines: [line("l1", "a", "b"), line("l2", "b2", "c"), line("l3", "b", "d", true)],
      circles: [],
      constraints: [{ kind: "coincident", refs: ["b", "b2"] }],
    };
    expect(findChain(geo, "l1", true).links.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(findChain(geo, "l3", true).links.map((l) => l.id)).toEqual(["l3"]);
  });

  it("stops where more than one other curve meets", () => {
    const geo: OffsetGeometry = {
      points: pts([["a", 0, 0], ["b", 10, 0], ["c", 20, 5], ["d", 20, -5]]),
      lines: [line("l1", "a", "b"), line("l2", "b", "c"), line("l3", "b", "d")],
      circles: [],
    };
    expect(findChain(geo, "l1", true).links.map((l) => l.id)).toEqual(["l1"]);
  });

  it("is a circle alone, which has no ends", () => {
    const geo: OffsetGeometry = { points: pts([["m", 0, 0]]), lines: [], circles: [{ id: "c1", center: "m", radius: 5, construction: false }] };
    expect(findChain(geo, "c1", true)).toMatchObject({ closed: false, links: [{ id: "c1", kind: "circle" }] });
  });

  it("refuses what cannot be offset, with the code that says why", () => {
    const code = (f: () => unknown): string | undefined => {
      try {
        f();
      } catch (e) {
        if (e instanceof Invalid) return e.code ?? "no code";
      }
      return undefined;
    };
    const geo = rectangle();
    expect(code(() => findChain({ ...geo, texts: [{ id: "t1" }] }, "t1", true))).toBe("modifyText");
    expect(code(() => findChain(geo, "l9", true))).toBe("no code");
    expect(code(() => findChain({ ...geo, patterns: [{ instances: [{ copies: ["l3"] }] }] }, "l1", true))).toBe("modifyPatternCopy");
    // A projected arc is a source like a projected line or circle (the engine takes it as a fixed arc of the solver).
    const face: OffsetGeometry = {
      ...geo,
      projected: { points: [{ id: "@vertex:a", x: 0, y: 0 }, { id: "@vertex:b", x: 5, y: 0 }, { id: "@center:e", x: 2, y: 2 }], lines: [], circles: [], arcs: [{ id: "@edge:e", center: "@center:e", start: "@vertex:a", end: "@vertex:b", radius: 2 }] },
    };
    expect(code(() => findChain(face, "@edge:e", true))).toBeUndefined();
  });
});

describe("the side", () => {
  it("is the left of a line's direction, the inside of a circle, an arc and an ellipse; a point on the curve counts as left", () => {
    const rect = rectangle();
    expect(sideTowards(rect, findChain(rect, "l1", false), [10, 4])).toBe(1);
    expect(sideTowards(rect, findChain(rect, "l1", false), [10, -4])).toBe(-1);
    expect(sideTowards(rect, findChain(rect, "l1", false), [10, 0])).toBe(1);
    const s = slot();
    expect(sideTowards(s, findChain(s, "right", false), [20, 1])).toBe(1);
    expect(sideTowards(s, findChain(s, "right", false), [30, 0])).toBe(-1);
    const ellipse: OffsetGeometry = { points: pts([["c", 0, 0], ["m", 20, 0], ["n", 0, 10]]), lines: [], circles: [], ellipses: [{ id: "e1", center: "c", majorEnd: "m", minorEnd: "n", construction: false }] };
    const chain = findChain(ellipse, "e1", true);
    expect(sideTowards(ellipse, chain, [1, 1])).toBe(1);
    expect(sideTowards(ellipse, chain, [25, 0])).toBe(-1);
  });
});

describe("a rectangle", () => {
  it("outside: four copies that share their corners, at the miters, the clicked line first", () => {
    const geo = rectangle();
    const chain = findChain(geo, "l2", true);
    const plan = planOffset(geo, chain, 3, sideTowards(geo, chain, [30, 5]));
    expect(plan.linked).toBe(true);
    expect(plan.approx).toEqual([]);
    expect(plan.copies.map((c) => c.source)).toEqual(["l2", "l3", "l4", "l1"]);
    const [right, top, left, bottom] = plan.copies.map(lineOf) as [ReturnType<typeof lineOf>, ReturnType<typeof lineOf>, ReturnType<typeof lineOf>, ReturnType<typeof lineOf>];
    expect([at(right.a), at(right.b)]).toEqual([[23, -3], [23, 13]]);
    expect([at(top.a), at(top.b)]).toEqual([[23, 13], [-3, 13]]);
    expect([at(left.a), at(left.b)]).toEqual([[-3, 13], [-3, -3]]);
    expect([at(bottom.a), at(bottom.b)]).toEqual([[-3, -3], [23, -3]]);
    // The corner is one point for the two copies that meet there.
    expect(right.b.key).toBe(top.a.key);
    expect(left.b.key).toBe(bottom.a.key);
    expect(bottom.b.key).toBe(right.a.key);
    expect(new Set([right.a.key, right.b.key, top.b.key, left.b.key]).size).toBe(4);
  });

  it("inside: the copies are shorter by twice the distance", () => {
    const geo = rectangle();
    const chain = findChain(geo, "l1", true);
    const plan = planOffset(geo, chain, 3, sideTowards(geo, chain, [10, 5]));
    const bottom = lineOf(plan.copies[0]);
    expect([at(bottom.a), at(bottom.b)]).toEqual([[3, 3], [17, 3]]);
    const right = lineOf(plan.copies[1]);
    expect([at(right.a), at(right.b)]).toEqual([[17, 3], [17, 7]]);
  });

  it("inside too far: the short sides turn inside out or vanish, so it is refused as too large", () => {
    const geo = rectangle();
    const chain = findChain(geo, "l1", true);
    for (const d of [5, 6]) expect(() => planOffset(geo, chain, d, 1)).toThrowError(expect.objectContaining({ code: "offsetTooLarge" }));
    expect(() => planOffset(geo, chain, 4.9, 1)).not.toThrow();
  });

  it("a single line has open ends on its normals", () => {
    const geo = rectangle();
    const plan = planOffset(geo, findChain(geo, "l1", false), 4, 1);
    const copy = lineOf(plan.copies[0]);
    expect([at(copy.a), at(copy.b)]).toEqual([[0, 4], [20, 4]]);
    expect(copy.a.key).not.toBe(copy.b.key);
  });

  it("refuses a distance that is not greater than 0", () => {
    const geo = rectangle();
    expect(() => planOffset(geo, findChain(geo, "l1", false), 0, 1)).toThrowError(expect.objectContaining({ code: "dimensionNotPositive" }));
  });
});

describe("a chain walked backwards and open", () => {
  it("offsets the corner of two lines, one of them drawn the other way round", () => {
    const geo: OffsetGeometry = { points: pts([["a", 0, 0], ["b", 10, 0], ["c", 10, 10]]), lines: [line("l1", "a", "b"), line("l2", "c", "b")], circles: [] };
    const chain = findChain(geo, "l1", true);
    const plan = planOffset(geo, chain, 3, 1);
    const [first, second] = [lineOf(plan.copies[0]), lineOf(plan.copies[1])];
    expect([at(first.a), at(first.b)]).toEqual([[0, 3], [7, 3]]);
    // l2 runs from (10, 10) to (10, 0): its copy keeps that direction.
    expect([at(second.a), at(second.b)]).toEqual([[7, 10], [7, 3]]);
    expect(first.b.key).toBe(second.b.key);
  });
});

describe("a slot", () => {
  it("outside: the arcs get the larger radius about the same centres and the joints stay tangent", () => {
    const geo = slot();
    const chain = findChain(geo, "bottom", true);
    expect(chain.closed).toBe(true);
    const plan = planOffset(geo, chain, 3, -1);
    expect(plan.copies.map((c) => c.source)).toEqual(["bottom", "right", "top", "left"]);
    const [bottom, right, top, left] = plan.copies as [CopyPlan, CopyPlan, CopyPlan, CopyPlan];
    expect([at(lineOf(bottom).a), at(lineOf(bottom).b)]).toEqual([[0, -8], [20, -8]]);
    expect(arcOf(right)).toMatchObject({ radius: 8, centre: { id: "mr" } });
    expect([at(arcOf(right).start), at(arcOf(right).end)]).toEqual([[20, -8], [20, 8]]);
    expect([at(lineOf(top).a), at(lineOf(top).b)]).toEqual([[20, 8], [0, 8]]);
    expect(arcOf(left)).toMatchObject({ radius: 8, centre: { id: "ml" } });
    // The joint of the bottom line and the right arc is the same point for both copies.
    expect(lineOf(bottom).b.key).toBe(arcOf(right).start.key);
    expect(arcOf(left).end.key).toBe(lineOf(bottom).a.key);
  });

  it("inside: arcs shrink, and a distance that uses up the radius is too large", () => {
    const geo = slot();
    const chain = findChain(geo, "bottom", true);
    const plan = planOffset(geo, chain, 4.9, 1);
    expect(arcOf(plan.copies[1]).radius).toBeCloseTo(0.1, 9);
    expect(() => planOffset(geo, chain, 5, 1)).toThrowError(expect.objectContaining({ code: "offsetTooLarge" }));
    expect(() => planOffset(geo, chain, 6, 1)).toThrowError(expect.objectContaining({ code: "offsetTooLarge" }));
  });
});

describe("a line and the arc that runs on from it", () => {
  const geo: OffsetGeometry = {
    points: pts([["p0", 0, 0], ["pj", 10, 0], ["pe", 10, 10], ["m", 10, 5]]),
    lines: [line("line", "p0", "pj")],
    circles: [],
    arcs: [{ id: "arc", center: "m", start: "pj", end: "pe", construction: false }],
  };

  it("keeps the tangent joint: one shared point on the normal, the arc's end on its radius", () => {
    const chain = findChain(geo, "line", true);
    expect(chain.links.map((l) => l.id)).toEqual(["line", "arc"]);
    const plan = planOffset(geo, chain, 2, sideTowards(geo, chain, [5, 3]));
    const l = lineOf(plan.copies[0]);
    const a = arcOf(plan.copies[1]);
    expect([at(l.a), at(l.b)]).toEqual([[0, 2], [10, 2]]);
    expect(a.radius).toBeCloseTo(3, 9);
    expect([at(a.start), at(a.end)]).toEqual([[10, 2], [10, 8]]);
    expect(l.b.key).toBe(a.start.key);
  });

  it("the other side makes the arc larger", () => {
    const chain = findChain(geo, "line", true);
    const plan = planOffset(geo, chain, 2, -1);
    expect(arcOf(plan.copies[1]).radius).toBeCloseTo(7, 9);
    expect(at(arcOf(plan.copies[1]).start)).toEqual([10, -2]);
  });
});

describe("a circle", () => {
  const geo: OffsetGeometry = { points: pts([["m", 0, 0]]), lines: [], circles: [{ id: "c1", center: "m", radius: 5, construction: false }] };

  it("grows or shrinks about its own centre", () => {
    const chain = findChain(geo, "c1", true);
    expect(planOffset(geo, chain, 3, -1).copies[0]).toMatchObject({ kind: "circle", radius: 8, centre: { id: "m" } });
    expect(planOffset(geo, chain, 3, 1).copies[0]).toMatchObject({ kind: "circle", radius: 2 });
  });

  it("is too large when the radius is used up", () => {
    expect(() => planOffset(geo, findChain(geo, "c1", true), 5, 1)).toThrowError(expect.objectContaining({ code: "offsetTooLarge" }));
  });

  it("a projected circle gets a centre of its own at the same place", () => {
    const face: OffsetGeometry = { points: [], lines: [], circles: [], projected: { points: [{ id: "@center:e", x: 4, y: 6 }], lines: [], circles: [{ id: "@edge:e", center: "@center:e", radius: 5 }], arcs: [] } };
    const plan = planOffset(face, findChain(face, "@edge:e", true), 3, -1);
    expect(plan.copies[0]).toMatchObject({ kind: "circle", radius: 8, centre: { at: [4, 6] } });
  });
});

describe("a projected arc", () => {
  // The arc of radius 5 around (4, 6) from (9, 6) counter-clockwise to (4, 11): a quarter circle.
  const face: OffsetGeometry = {
    points: [],
    lines: [],
    circles: [],
    projected: {
      points: [{ id: "@center:e", x: 4, y: 6 }, { id: "@vertex:a", x: 9, y: 6 }, { id: "@vertex:b", x: 4, y: 11 }],
      lines: [],
      circles: [],
      arcs: [{ id: "@edge:e", center: "@center:e", start: "@vertex:a", end: "@vertex:b", radius: 5 }],
    },
  };

  it("is offset like a projected circle: the copy gets a centre of its own at the same place, the dimension holds the pair", () => {
    const chain = findChain(face, "@edge:e", true);
    expect(chain.links).toEqual([{ id: "@edge:e", kind: "arc", projected: true, construction: false, reversed: false }]);
    const outside = planOffset(face, chain, 3, sideTowards(face, chain, [10, 12]));
    expect(outside.linked).toBe(true);
    expect(outside.copies[0]).toMatchObject({ kind: "arc", radius: 8, source: "@edge:e", centre: { at: [4, 6] } });
    const inside = planOffset(face, chain, 3, sideTowards(face, chain, [5, 7]));
    expect(inside.copies[0]).toMatchObject({ kind: "arc", radius: 2, centre: { at: [4, 6] } });
  });
});

describe("a chain with a curve that is only approximated", () => {
  const geo: OffsetGeometry = {
    points: pts([["c", 0, 0], ["m", 20, 0], ["n", 0, 10], ["a", 40, 0], ["b", 50, 0]]),
    lines: [line("l1", "a", "b")],
    circles: [],
    ellipses: [{ id: "e1", center: "c", majorEnd: "m", minorEnd: "n", construction: false }],
  };

  it("asks for the curve's approximation with the signed distance (left of its direction positive) and is not linked", () => {
    const chain = findChain(geo, "e1", true);
    const plan = planOffset(geo, chain, 3, sideTowards(geo, chain, [30, 0]));
    expect(plan.linked).toBe(false);
    expect(plan.approx).toEqual([{ curve: "e1", distance: -3, construction: false }]);
    expect(plan.copies).toEqual([]);
  });

  it("offsets the lines of such a chain exactly, with ends of their own", () => {
    const chain = { links: [{ id: "l1", kind: "line" as const, projected: false, construction: false, reversed: false }, { id: "e1", kind: "ellipse" as const, projected: false, construction: false, reversed: false }], closed: false, start: 0 };
    const plan = planOffset(geo, chain, 2, 1);
    expect(plan.linked).toBe(false);
    expect(plan.approx.map((a) => a.curve)).toEqual(["e1"]);
    const copy = lineOf(plan.copies[0]);
    expect([at(copy.a), at(copy.b)]).toEqual([[40, 2], [50, 2]]);
  });
});
