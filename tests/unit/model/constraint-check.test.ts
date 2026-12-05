// What the sketch editor refuses before it asks the engine for the two constraints that join several elements (curvature, polygon): each
// refusal has its code (the sentences are in de/sketch/invalid.ts and en/sketch/invalid.ts). The same sentences are what a command or a
// script gets back through sketch.constraint.add.
import { describe, expect, it } from "vitest";
import type { ConstraintKind, SketchData } from "../../../app/src/document/types.ts";
import { checkBundleConstraint } from "../../../app/src/model/constraint-check.ts";
import { Invalid } from "../../../app/src/model/sketch-shape.ts";
import { catalogues } from "../../../app/src/i18n/core.ts";
import { lookup } from "../../../app/src/i18n/core.ts";
import { openWith } from "./copy-fixture.ts";

const pt = (id: string, x: number, y: number) => ({ id, x, y });

/**
 * l1 (p1-p2) and l2 (p3-p4) are lines, r1 an arc from p2 to p5, r2 an arc from p6 to p7 that shares no end with them, n1 an open spline from p5 to p8,
 * n2 a closed spline, o1 a conic from p8 to p10, e1 an ellipse, c1 a circle, u1 an elliptical arc from p9 to p10. p11 is joined to p2 by a coincident
 * constraint, so r3 (from p11 to p7) meets r1 (from p2 to p5) there.
 */
function sketch(): SketchData {
  return {
    points: [pt("p1", 0, 0), pt("p2", 10, 0), pt("p3", 30, 0), pt("p4", 40, 0), pt("p5", 10, 10), pt("p6", 50, 0), pt("p7", 50, 10), pt("p8", 20, 20), pt("p9", 30, 20), pt("p10", 40, 20), pt("p11", 10, 0), pt("p12", 0, 5), pt("p13", 0, 50)],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p3", p2: "p4", construction: false },
      { id: "l3", p1: "p11", p2: "p3", construction: false },
    ],
    circles: [{ id: "c1", center: "p12", radius: 4, construction: false }],
    arcs: [
      { id: "r1", center: "p12", start: "p2", end: "p5", construction: false },
      { id: "r2", center: "p12", start: "p6", end: "p7", construction: false },
      { id: "r3", center: "p12", start: "p11", end: "p7", construction: false },
    ],
    ellipses: [{ id: "e1", center: "p13", majorEnd: "p12", minorEnd: "p13", construction: false }],
    ellipseArcs: [{ id: "u1", center: "p13", majorEnd: "p12", minorEnd: "p13", start: "p9", end: "p10", construction: false }],
    splines: [
      { id: "n1", degree: 3, poles: ["p5", "p8", "p9", "p10"], knots: [0, 1], mults: [4, 4], construction: false },
      { id: "n2", degree: 3, poles: ["p5", "p8", "p9", "p10"], knots: [0, 1], mults: [4, 4], periodic: true, construction: false },
    ],
    conics: [{ id: "o1", start: "p8", apex: "p9", end: "p10", rho: { value: 0.4 }, construction: false }],
    constraints: [{ id: "k1", kind: "coincident", refs: ["p11", "p2"] }],
  } as unknown as SketchData;
}

function refusal(kind: ConstraintKind, refs: string[]): Invalid | null {
  try {
    checkBundleConstraint(sketch(), kind, refs);
    return null;
  } catch (e) {
    if (e instanceof Invalid) return e;
    throw e;
  }
}

describe("curvature between two curves", () => {
  it("is allowed at a shared end point: the same point, or points joined by a coincident constraint", () => {
    // r1 ends at p5, n1 starts at p5.
    expect(refusal("curvature", ["r1", "n1"])).toBeNull();
    expect(refusal("curvature", ["n1", "r1"])).toBeNull();
    // r1 starts at p2, r3 at p11, and a coincident constraint joins p2 and p11: they meet there.
    expect(refusal("curvature", ["r1", "r3"])).toBeNull();
    // l3 starts at p11 (joined to p2) but n1 ends at p5 and p10: no shared end point.
    expect(refusal("curvature", ["l3", "n1"])?.code).toBe("curvatureNoJoint");
    // n1 and o1 both end at p10: a spline and a conic meet end to end. n1 and r2 share nothing.
    expect(refusal("curvature", ["n1", "o1"])).toBeNull();
    expect(refusal("curvature", ["n1", "r2"])?.code).toBe("curvatureNoJoint");
  });

  it("is refused for two lines (the sentence points to Kollinear)", () => {
    const refused = refusal("curvature", ["l1", "l2"])!;
    expect(refused.code).toBe("curvatureTwoLines");
    expect(lookup(catalogues.de, "sketch.reject.invalidCode.curvatureTwoLines")).toContain("Kollinear");
    expect(lookup(catalogues.en, "sketch.reject.invalidCode.curvatureTwoLines")).toContain("Collinear");
  });

  it("is refused for a curve with itself", () => {
    expect(refusal("curvature", ["r1", "r1"])?.code).toBe("curvatureSelf");
  });

  it("is refused for a circle, an ellipse and a closed spline (no ends)", () => {
    for (const ring of ["c1", "e1", "n2"]) {
      expect([ring, refusal("curvature", [ring, "r1"])?.code]).toEqual([ring, "curvatureNoEnds"]);
      expect([ring, refusal("curvature", ["r1", ring])?.code]).toEqual([ring, "curvatureNoEnds"]);
    }
  });

  it("is refused for a line against an arc, an elliptical arc or a conic (their curvature is never 0), but not against a spline", () => {
    for (const bent of ["r1", "u1", "o1"]) expect([bent, refusal("curvature", ["l1", bent])?.code]).toEqual([bent, "curvatureLineCurved"]);
    // A line and an open spline may meet with curvature 0 at the end of the spline; the sketch decides, so the only refusal here is the missing joint.
    expect(refusal("curvature", ["l1", "n1"])?.code).toBe("curvatureNoJoint");
  });

  it("is refused where the two curves share no end point, and for something that is no curve of the sketch", () => {
    expect(refusal("curvature", ["r1", "r2"])?.code).toBe("curvatureNoJoint");
    expect(refusal("curvature", ["r1", "p1"])?.code).toBe("curvatureNoJoint");
    expect(refusal("curvature", ["r1", "@edge:e9"])?.code).toBe("curvatureNoJoint");
    expect(refusal("curvature", ["r1"])?.code).toBe("curvatureNoJoint");
  });

  it("says each refusal in German and English", () => {
    for (const code of ["curvatureNoJoint", "curvatureNoEnds", "curvatureTwoLines", "curvatureLineCurved", "curvatureSelf", "polygonChain", "polygonCircle"]) {
      for (const language of ["de", "en"] as const) expect([code, lookup(catalogues[language], `sketch.reject.invalidCode.${code}` as "sketch.reject.invalidCode.polygonChain")]).not.toEqual([code, ""]);
    }
  });
});

describe("a polygon constraint", () => {
  it("is refused as a chain that is not closed, and without its circle", () => {
    const s = sketch();
    expect(() => checkBundleConstraint(s, "polygon", ["c1", "l1", "l2", "l3"])).toThrow(Invalid);
    expect(refusal("polygon", ["c1", "l1", "l2", "l3"])?.code).toBe("polygonChain");
    expect(refusal("polygon", ["l1", "l2", "l3", "l1"])?.code).toBe("polygonCircle");
  });
});

describe("through the editor", () => {
  it("answers a refused curvature with its code, nothing is committed and the engine is never asked", async () => {
    const s = await openWith(sketch());
    const before = s.now();
    const outcome = await s.editor.addConstraint("curvature", ["l1", "l2"]);
    expect(outcome).toMatchObject({ ok: false, reason: "invalid", code: "curvatureTwoLines" });
    expect(s.now()).toBe(before);
    expect(await s.editor.addConstraint("polygon", ["c1", "l1"])).toMatchObject({ ok: false, reason: "invalid", code: "polygonChain" });
  });

  it("answers a polygon of more than 100 sides with the count of the sides", async () => {
    const n = 101;
    const points = Array.from({ length: n }, (_, i) => pt(`p${i + 1}`, Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n)));
    const lines = points.map((p, i) => ({ id: `l${i + 1}`, p1: p.id, p2: points[(i + 1) % n]!.id, construction: false }));
    const big: SketchData = { points: [...points, pt("p200", 0, 0)], lines, circles: [{ id: "c1", center: "p200", radius: 1, construction: true }], constraints: [] };
    const s = await openWith(big);
    expect(await s.editor.addConstraint("polygon", ["c1", ...lines.map((l) => l.id)])).toMatchObject({
      ok: false,
      reason: "invalid",
      code: "polygonSides",
      params: { min: 3, max: 100, got: 101 },
    });
  });

  it("makes a constraint of a kind that passes the rules (curvature at a shared end point) as one step with its id", async () => {
    const s = await openWith(sketch());
    expect(await s.editor.addConstraint("curvature", ["r1", "n1"])).toEqual({ ok: true });
    const made = s.now().constraints.find((c) => c.kind === "curvature");
    expect(made).toMatchObject({ refs: ["r1", "n1"] });
    expect(s.now().steps?.at(-1)).toMatchObject({ kind: "constraint", members: [made!.id] });
  });
});
