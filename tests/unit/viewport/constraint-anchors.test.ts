// Where the symbols of the constraints stand at the geometry: the new kinds (curvature at the joint, concentric and
// polygon at the centre, symmetry on each of the two mirrored elements, midpoint at the point, collinear on each line) and that no two symbols
// cover each other. Pure functions, no layer and no overlay.
import { describe, expect, it } from "vitest";
import type { SketchConstraintView, SketchView } from "../../../app/src/model/editors.ts";
import { DEFAULT_FOV_Y, type Lens } from "../../../app/src/viewport/camera.ts";
import { CENTRE_CLEARANCE_PX, constraintAnchors, GLYPH_OFFSET_PX, GLYPH_SIZE_PX, jointPositions } from "../../../app/src/viewport/sketch/anchors.ts";
import { frameOfView, makeProjector, viewLookingOnto } from "../../../app/src/viewport/sketch/frame.ts";
import { buildScene } from "../../../app/src/viewport/sketch/scene.ts";
import { rectangleView } from "./sketch-fixtures.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 900, height: 600 };
const bounds = { width: lens.width, height: lens.height };

type P = { id: string; x: number; y: number };
const point = (p: P) => ({ ...p, state: "under" as const });

interface Parts {
  points: P[];
  lines?: [string, string, string][];
  circles?: [string, string, number][];
  arcs?: [string, string, string, string][];
  constraints: SketchConstraintView[];
}

/** A sketch of the given points, lines, circles, arcs and constraints (nothing else), looked at straight from the front, centred at (0, 0). */
function setup(parts: Parts) {
  const base = rectangleView({});
  const view = {
    ...base,
    points: parts.points.map(point),
    lines: (parts.lines ?? []).map(([id, p1, p2]) => ({ id, p1, p2, construction: false, state: "under" as const })),
    circles: (parts.circles ?? []).map(([id, center, radius]) => ({ id, center, radius, construction: false, state: "under" as const })),
    arcs: (parts.arcs ?? []).map(([id, center, start, end]) => ({ id, center, start, end, construction: false, state: "under" as const })),
    constraints: parts.constraints,
    dimensions: [],
    profiles: [],
  } as unknown as SketchView;
  const frame = frameOfView(view);
  const proj = makeProjector(viewLookingOnto(frame, { target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 160 }, [0, 0, 0]), lens, frame);
  const scene = buildScene(view);
  // Like the layer: the symbols of tangent and curvature stand at the joint the engine holds them at.
  const anchors = constraintAnchors(view.constraints, scene, [], proj, bounds, jointPositions(view, scene));
  return { view, proj, anchors, at: (id: string) => anchors.find((a) => a.id === id) };
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const k = (id: string, kind: SketchConstraintView["kind"], refs: string[], state: SketchConstraintView["state"] = "ok"): SketchConstraintView => ({ id, kind, refs, state });

describe("anchors of the new kinds", () => {
  it("curvature stands at the joint of the two curves, like tangent, and is one symbol", () => {
    // A line ending where an arc starts: they touch at (30, 0).
    const parts: Omit<Parts, "constraints"> = {
      points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 30, y: 0 }, { id: "c", x: 30, y: 20 }, { id: "e", x: 50, y: 20 }],
      lines: [["l1", "a", "b"]],
      arcs: [["r1", "c", "b", "e"]],
    };
    const { proj, at, anchors } = setup({ ...parts, constraints: [k("kc", "curvature", ["l1", "r1"]), k("kt", "tangent", ["l1", "r1"])] });
    const joint = proj.toScreen(30, 0)!;
    const c = at("kc")!;
    expect(c).toBeDefined();
    expect(dist(c, joint)).toBeGreaterThanOrEqual(GLYPH_OFFSET_PX - 1);
    expect(dist(c, joint)).toBeLessThan(GLYPH_OFFSET_PX + 2 * GLYPH_SIZE_PX);
    expect(anchors.map((a) => a.id).sort()).toEqual(["kc", "kt"]);
    // It does not cover the tangent symbol on the same joint.
    const t = at("kt")!;
    expect(Math.abs(c.x - t.x) >= GLYPH_SIZE_PX || Math.abs(c.y - t.y) >= GLYPH_SIZE_PX).toBe(true);
  });

  describe("tangent and curvature in a D-shape stand at the one joint the engine holds them at (model/sketch-joints.ts)", () => {
    // A line and an arc that meet at BOTH ends: the solver holds the constraint at one of the two, by the order of the references.
    const near = (anchor: { x: number; y: number }, proj: ReturnType<typeof setup>["proj"], x: number, y: number) => dist(anchor, proj.toScreen(x, y)!);
    const base = {
      points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 60, y: 0 }, { id: "c", x: 30, y: 0 }],
      lines: [["l1", "b", "a"]] as [string, string, string][],
      arcs: [["r1", "c", "a", "b"]] as [string, string, string, string][],
    };

    it.each([
      { refs: ["l1", "r1"], joint: [60, 0], other: [0, 0] },
      { refs: ["r1", "l1"], joint: [0, 0], other: [60, 0] },
    ])("the same point (rule 1): the references $refs hold it at the end the engine takes first", ({ refs, joint, other }) => {
      for (const kind of ["tangent", "curvature"] as const) {
        const { at, proj } = setup({ ...base, constraints: [k("k1", kind, refs)] });
        const a = at("k1")!;
        expect(near(a, proj, joint[0]!, joint[1]!)).toBeLessThan(near(a, proj, other[0]!, other[1]!));
        expect(near(a, proj, joint[0]!, joint[1]!)).toBeLessThan(GLYPH_OFFSET_PX + 2 * GLYPH_SIZE_PX);
      }
    });

    it("a direct coincident constraint (rule 2): the first one in the order of the sketch wins, whatever end comes first", () => {
      const points = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 60, y: 0 }, { id: "s", x: 0, y: 0 }, { id: "e", x: 60, y: 0 }, { id: "c", x: 30, y: 0 }];
      const parts = { points, lines: [["l1", "a", "b"]] as [string, string, string][], arcs: [["r1", "c", "s", "e"]] as [string, string, string, string][] };
      // The end of the line and the end of the arc are joined first, the starts after them: the joint is at the ends (60, 0), not at the starts.
      const { at, proj } = setup({ ...parts, constraints: [k("j1", "coincident", ["b", "e"]), k("j2", "coincident", ["a", "s"]), k("k1", "tangent", ["l1", "r1"])] });
      expect(near(at("k1")!, proj, 60, 0)).toBeLessThan(near(at("k1")!, proj, 0, 0));
      // The other order of the two coincident constraints turns it round.
      const turned = setup({ ...parts, constraints: [k("j2", "coincident", ["a", "s"]), k("j1", "coincident", ["b", "e"]), k("k1", "tangent", ["l1", "r1"])] });
      expect(near(turned.at("k1")!, turned.proj, 0, 0)).toBeLessThan(near(turned.at("k1")!, turned.proj, 60, 0));
    });

    it("a chain through a middle point and through the origin (rule 3): the first end pair of the first curve that a chain joins", () => {
      const points = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 60, y: 0 }, { id: "s", x: 0, y: 0 }, { id: "e", x: 60, y: 0 }, { id: "m", x: 60, y: 0 }, { id: "c", x: 30, y: 0 }];
      const parts = { points, lines: [["l1", "a", "b"]] as [string, string, string][], arcs: [["r1", "c", "s", "e"]] as [string, string, string, string][] };
      // a is the origin, s is the origin (two coincident constraints with @origin), b and e meet at m. No direct constraint joins an end of the line to an end of the arc.
      const constraints = [k("j1", "coincident", ["a", "@origin"]), k("j2", "coincident", ["s", "@origin"]), k("j3", "coincident", ["b", "m"]), k("j4", "coincident", ["m", "e"])];
      // The line first: its start a before its end b, and a is joined to the start of the arc through the origin.
      const first = setup({ ...parts, constraints: [...constraints, k("k1", "tangent", ["l1", "r1"])] });
      expect(near(first.at("k1")!, first.proj, 0, 0)).toBeLessThan(near(first.at("k1")!, first.proj, 60, 0));
      // The arc first: its start s before its end e: also at the start (the same pair).
      const second = setup({ ...parts, constraints: [...constraints, k("k1", "curvature", ["r1", "l1"])] });
      expect(near(second.at("k1")!, second.proj, 0, 0)).toBeLessThan(near(second.at("k1")!, second.proj, 60, 0));
      // With the starts apart (nothing joins them), only the ends are joined, through the chain.
      const apart = setup({ ...parts, constraints: [constraints[2]!, constraints[3]!, k("k1", "tangent", ["l1", "r1"])] });
      expect(near(apart.at("k1")!, apart.proj, 60, 0)).toBeLessThan(near(apart.at("k1")!, apart.proj, 0, 0));
    });
  });

  describe("concentric: one symbol at the common centre, inside the rings when the smaller ring clears it", () => {
    const withRadii = (rInner: number, rOuter: number) => {
      const mm = setup({ points: [{ id: "m", x: 0, y: 0 }], constraints: [] }).proj.mmPerPx;
      const s = setup({ points: [{ id: "m", x: 0, y: 0 }], circles: [["c1", "m", rInner * mm], ["c2", "m", rOuter * mm]], constraints: [k("kk", "concentric", ["c1", "c2"])] });
      return { ...s, centre: s.proj.toScreen(0, 0)! };
    };

    it("wide rings: the symbol stands beside the centre, inside the smaller ring", () => {
      const { at, centre } = withRadii(CENTRE_CLEARANCE_PX + 10, CENTRE_CLEARANCE_PX + 60);
      const a = at("kk")!;
      expect(a).toBeDefined();
      expect(dist(a, centre)).toBeCloseTo(GLYPH_OFFSET_PX, 3);
      // The whole box lies inside the smaller ring.
      expect(dist(a, centre) + (GLYPH_SIZE_PX / 2) * Math.SQRT2).toBeLessThan(CENTRE_CLEARANCE_PX + 10);
    });

    it("narrow rings: the symbol stands outside the larger curve, so no ring runs through it", () => {
      const { at, centre } = withRadii(10, 30);
      expect(dist(at("kk")!, centre)).toBeGreaterThan(30 + GLYPH_SIZE_PX / 2 - 1);
    });

    it("is one symbol, never one per curve", () => {
      expect(withRadii(10, 30).anchors).toHaveLength(1);
      expect(withRadii(CENTRE_CLEARANCE_PX + 10, CENTRE_CLEARANCE_PX + 60).anchors).toHaveLength(1);
    });
  });

  describe("polygon: one symbol at the centre of the helper circle", () => {
    const polygon = (rPx: number) => {
      const mm = setup({ points: [{ id: "m", x: 0, y: 0 }], constraints: [] }).proj.mmPerPx;
      const s = setup({ points: [{ id: "m", x: 0, y: 0 }], circles: [["h", "m", rPx * mm]], constraints: [k("kp", "polygon", ["h", "l1", "l2", "l3"])] });
      return { ...s, centre: s.proj.toScreen(0, 0)! };
    };

    it("a wide circle holds the symbol beside the centre", () => {
      const { at, centre, anchors } = polygon(CENTRE_CLEARANCE_PX + 40);
      expect(anchors).toHaveLength(1);
      expect(dist(at("kp")!, centre)).toBeCloseTo(GLYPH_OFFSET_PX, 3);
    });

    it("a small circle: the symbol stands outside it", () => {
      const { at, centre } = polygon(14);
      expect(dist(at("kp")!, centre)).toBeGreaterThan(14 + GLYPH_SIZE_PX / 2 - 1);
    });
  });

  describe("symmetry: one symbol on each of the two mirrored elements", () => {
    it("two points: k and k#2, each beside its point, the axis carries none", () => {
      const { proj, anchors, at } = setup({
        points: [{ id: "a", x: -30, y: 10 }, { id: "b", x: 30, y: 10 }, { id: "c", x: 0, y: -20 }, { id: "d", x: 0, y: 40 }],
        lines: [["axis", "c", "d"]],
        constraints: [k("ks", "symmetric", ["a", "b", "axis"])],
      });
      expect(anchors.map((a) => a.id)).toEqual(["ks", "ks#2"]);
      expect(dist(at("ks")!, proj.toScreen(-30, 10)!)).toBeCloseTo(GLYPH_OFFSET_PX, 3);
      expect(dist(at("ks#2")!, proj.toScreen(30, 10)!)).toBeCloseTo(GLYPH_OFFSET_PX, 3);
    });

    it("two lines: the first symbol stands by the first line, the second by the second", () => {
      const { proj, at } = setup({
        points: [{ id: "a", x: -40, y: 0 }, { id: "b", x: -20, y: 0 }, { id: "c", x: 20, y: 0 }, { id: "d", x: 40, y: 0 }, { id: "e", x: 0, y: -20 }, { id: "f", x: 0, y: 20 }],
        lines: [["l1", "a", "b"], ["l2", "c", "d"], ["axis", "e", "f"]],
        constraints: [k("ks", "symmetric", ["l1", "l2", "axis"])],
      });
      const one = proj.toScreen(-30, 0)!, two = proj.toScreen(30, 0)!;
      expect(dist(at("ks")!, one)).toBeLessThan(dist(at("ks")!, two));
      expect(dist(at("ks#2")!, two)).toBeLessThan(dist(at("ks#2")!, one));
    });

    it("an element that is gone leaves one symbol (the other one still shows)", () => {
      const { anchors } = setup({ points: [{ id: "a", x: 0, y: 0 }], constraints: [k("ks", "symmetric", ["a", "x9", "axis"])] });
      expect(anchors.map((a) => a.id)).toEqual(["ks"]);
    });
  });

  it("midpoint stands beside its point, whichever reference is the point", () => {
    const parts: Omit<Parts, "constraints"> = { points: [{ id: "a", x: -20, y: 0 }, { id: "b", x: 20, y: 0 }, { id: "m", x: 0, y: 0 }], lines: [["l", "a", "b"]] };
    for (const refs of [["m", "l"], ["l", "m"]]) {
      const { proj, at } = setup({ ...parts, constraints: [k("km", "midpoint", refs)] });
      expect(dist(at("km")!, proj.toScreen(0, 0)!)).toBeCloseTo(GLYPH_OFFSET_PX, 3);
    }
  });

  it("collinear: one symbol on each of the two lines", () => {
    const { proj, anchors, at } = setup({
      points: [{ id: "a", x: -40, y: 0 }, { id: "b", x: -10, y: 0 }, { id: "c", x: 10, y: 0 }, { id: "d", x: 40, y: 0 }],
      lines: [["l1", "a", "b"], ["l2", "c", "d"]],
      constraints: [k("kl", "collinear", ["l1", "l2"])],
    });
    expect(anchors.map((a) => a.id)).toEqual(["kl", "kl#2"]);
    expect(at("kl")!.x).toBeLessThan(proj.toScreen(0, 0)!.x);
    expect(at("kl#2")!.x).toBeGreaterThan(proj.toScreen(0, 0)!.x);
  });
});

describe("symbols do not cover each other", () => {
  it("many kinds on one corner and one line: no two boxes overlap, and the same input gives the same places", () => {
    const parts: Parts = {
      points: [{ id: "a", x: -30, y: 0 }, { id: "b", x: 30, y: 0 }, { id: "m", x: 0, y: 0 }],
      lines: [["l", "a", "b"]],
      constraints: [
        k("k1", "horizontal", ["l"]),
        k("k2", "midpoint", ["m", "l"]),
        k("k3", "fix", ["m"]),
        k("k4", "coincident", ["m", "@origin"]),
        k("k5", "symmetric", ["a", "b", "l"], "partiallyRedundant"),
        k("k6", "pointOnCurve", ["m", "l"]),
        k("k7", "equal", ["l", "l"]),
        k("k8", "collinear", ["l", "l"], "conflicting"),
      ],
    };
    const first = setup(parts);
    expect(setup(parts).anchors).toEqual(first.anchors);
    expect(first.anchors.length).toBeGreaterThanOrEqual(10);
    for (let i = 0; i < first.anchors.length; i++) {
      for (let j = i + 1; j < first.anchors.length; j++) {
        const x = first.anchors[i]!, y = first.anchors[j]!;
        expect(Math.abs(x.x - y.x) < GLYPH_SIZE_PX && Math.abs(x.y - y.y) < GLYPH_SIZE_PX, `${x.id} and ${y.id}`).toBe(false);
      }
    }
  });

  it("the glyph box is the size the overlay draws (24 px) and stays inside the view", () => {
    expect(GLYPH_SIZE_PX).toBe(24);
    const { anchors } = setup({ points: [{ id: "a", x: 0, y: 0 }], constraints: [k("k1", "fix", ["a"])] });
    expect(anchors).toHaveLength(1);
    for (const a of anchors) {
      expect(a.x).toBeGreaterThanOrEqual(GLYPH_SIZE_PX / 2);
      expect(a.y).toBeGreaterThanOrEqual(GLYPH_SIZE_PX / 2);
      expect(a.x).toBeLessThanOrEqual(bounds.width - GLYPH_SIZE_PX / 2);
      expect(a.y).toBeLessThanOrEqual(bounds.height - GLYPH_SIZE_PX / 2);
    }
  });
});
