// The places points are joined at: one rule (model/sketch-joints.ts, JoinedPoints) and one union-find (model/union-find.ts) behind the modules that used to
// keep their own copies: the offset chain (model/offset-math.ts), the blend's free end (sketch-modify/blend.ts, tested with the editor in
// sketch-modify-corner.test.ts), the groups of copies (sketch-relations.ts) and the automatic constraints (model/auto-constrain.ts).
import { describe, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import { findChain, type OffsetGeometry } from "../../../app/src/model/offset-math.ts";
import { JoinedPoints } from "../../../app/src/model/sketch-joints.ts";
import { copyGroups } from "../../../app/src/model/sketch-relations.ts";
import { UnionFind } from "../../../app/src/model/union-find.ts";

const pts = (list: [string, number, number][]) => list.map(([id, x, y]) => ({ id, x, y }));
const line = (id: string, p1: string, p2: string, construction = false) => ({ id, p1, p2, construction });
const coincident = (id: string, a: string, b: string) => ({ id, kind: "coincident" as const, refs: [a, b] });

describe("UnionFind", () => {
  it("is a group of its own for an id never joined, and joins through chains", () => {
    const u = new UnionFind();
    expect(u.same("a", "a")).toBe(true);
    expect(u.same("a", "b")).toBe(false);
    expect(u.union("a", "b")).toBe(true);
    expect(u.union("b", "c")).toBe(true);
    expect(u.union("c", "a")).toBe(false); // joined already
    expect(u.same("a", "c")).toBe(true);
    expect(u.find("a")).toBe(u.find("c"));
    expect(u.find("x")).toBe("x");
  });
});

describe("JoinedPoints.place", () => {
  it("names one place for every point of a chain of coincident constraints, @origin and projected points included", () => {
    const j = new JoinedPoints({ constraints: [coincident("k1", "a", "m"), coincident("k2", "m", "e"), coincident("k3", "p", "@origin"), { kind: "fix", refs: ["q"] }, { kind: "coincident", refs: ["x"] }] });
    expect(j.place("a")).toBe(j.place("e"));
    expect(j.place("p")).toBe(j.place("@origin"));
    expect(j.place("a")).not.toBe(j.place("p"));
    // Only a coincident constraint of exactly two points joins; a point nobody joined is its own place.
    expect(j.place("q")).toBe("q");
    expect(j.place("x")).toBe("x");
    expect(j.same("a", "e")).toBe(j.place("a") === j.place("e"));
  });
});

describe("the offset chain follows the places of the joint rule", () => {
  it("walks over lines joined by a chain of coincident constraints, not only by one shared point", () => {
    // s1 ends at b, s2 starts at c, s3 starts at d: b joins m joins c (a chain), c is not b.
    const geo: OffsetGeometry = {
      points: pts([["a", 0, 0], ["b", 10, 0], ["m", 10, 0], ["c", 10, 0], ["d", 20, 5], ["e", 30, 5]]),
      lines: [line("s1", "a", "b"), line("s2", "c", "d"), line("s3", "d", "e")],
      circles: [],
      constraints: [coincident("k1", "b", "m"), coincident("k2", "m", "c")],
    };
    const chain = findChain(geo, "s1", true);
    expect(chain.closed).toBe(false);
    expect(chain.links.map((l) => l.id)).toEqual(["s1", "s2", "s3"]);
    // Without the chain the lines do not hang together.
    expect(findChain({ ...geo, constraints: [coincident("k1", "b", "m")] }, "s1", true).links.map((l) => l.id)).toEqual(["s1"]);
  });

  it("ends the chain where more than one other curve meets (a branch), through joined points as through shared ones", () => {
    const geo: OffsetGeometry = {
      points: pts([["a", 0, 0], ["b", 10, 0], ["c", 10, 0], ["d", 10, 0], ["e", 20, 0], ["f", 10, 9]]),
      lines: [line("s1", "a", "b"), line("s2", "c", "e"), line("s3", "d", "f")],
      circles: [],
      constraints: [coincident("k1", "b", "c"), coincident("k2", "b", "d")],
    };
    expect(findChain(geo, "s1", true).links.map((l) => l.id)).toEqual(["s1"]);
  });

  it("takes the ends of an arc as the ends of a line (sketch-joints endPointsOf), none from a circle", () => {
    const geo: OffsetGeometry = {
      points: pts([["a", 0, 0], ["b", 10, 0], ["c", 5, 0], ["s", 10, 0], ["t", 20, 5], ["m", 15, 5]]),
      lines: [line("l1", "a", "b")],
      circles: [],
      arcs: [{ id: "r1", center: "m", start: "s", end: "t", construction: false }],
      constraints: [coincident("k1", "b", "s")],
    };
    expect(findChain(geo, "l1", true).links.map((l) => l.id)).toEqual(["l1", "r1"]);
    // A circle has no ends: a chain of its own.
    const withCircle: OffsetGeometry = { ...geo, circles: [{ id: "c1", center: "c", radius: 2, construction: false }] };
    expect(findChain(withCircle, "c1", true).links.map((l) => l.id)).toEqual(["c1"]);
  });

  it("walks onto a fixed edge of the face the sketch lies on that meets the line at an end", () => {
    const geo: OffsetGeometry = {
      points: pts([["a", 0, 0], ["b", 10, 0]]),
      lines: [line("l1", "a", "b")],
      circles: [],
      constraints: [coincident("k1", "b", "@vertex:v")],
      projected: { points: [{ id: "@vertex:v", x: 10, y: 0 }, { id: "@vertex:w", x: 10, y: 8 }], lines: [{ id: "@edge:e", p1: "@vertex:v", p2: "@vertex:w" }], circles: [], arcs: [] },
    };
    const chain = findChain(geo, "l1", true);
    expect(chain.links.map((l) => [l.id, l.projected])).toEqual([["l1", false], ["@edge:e", true]]);
  });
});

describe("the groups of copies use the shared union-find", () => {
  it("joins a source with its mirror image and with its pattern copies, over mirrors of mirrors", () => {
    const sk: SketchData = {
      points: pts([["a", 0, 0], ["b", 1, 0], ["c", 0, 5], ["d", 1, 5], ["e", 0, -5], ["f", 1, -5], ["u", 0, 2], ["v", 1, 2]]),
      lines: [line("l1", "a", "b"), line("l2", "c", "d"), line("l3", "e", "f"), line("axis", "u", "v", true)],
      circles: [],
      constraints: [
        { id: "k1", kind: "symmetric", refs: ["l1", "l2", "axis"] },
        { id: "k2", kind: "symmetric", refs: ["l2", "l3", "axis"] },
        { id: "k3", kind: "fix", refs: ["l1"] },
      ],
    };
    expect(copyGroups(sk)).toEqual([["l1", "l2", "l3"]]);
  });
});
