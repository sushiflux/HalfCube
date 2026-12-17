// The constraint tools of the group "Abhängigkeiten": which references each tool takes as its next pick, which it refuses and why,
// what the hint line asks for, the hover (only what fits lights up), taking back the last pick (Esc and the right mouse button), fixing that switches
// and curvature that replaces a tangent. The rules run on a sketch view built from one SketchData (the same data checks the editor's own rules for
// curvature); the tools run on the fake editor; what the engine answers for the kinds it knows today is in the last block (skipped when the native
// engine build is missing).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ConstraintKind, GeometricConstraint, SketchData } from "../../../app/src/document/types.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import { checkBundleConstraint } from "../../../app/src/model/constraint-check.ts";
import type { EditOutcome, SketchView } from "../../../app/src/model/index.ts";
import { Invalid } from "../../../app/src/model/sketch-shape.ts";
import {
  ConstraintTool,
  applyConstraint,
  constraintFromSelection,
  constraintMadeFromSelection,
  judgePick,
  makeConstraint,
  refOfId,
  resolveConstraint,
  type ConstraintToolId,
  type Ref,
  type Verdict,
} from "../../../app/src/screens/sketch/constraint-tool.ts";
import { drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import type { EditAction, Notice, Pointer, PromptId, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mm, openWith } from "../model/copy-fixture.ts";
import { realLink } from "../model/real-engine-link.ts";
import { FakeEditor, FakeLayer, PX_PER_MM, px } from "./fakes.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

// ------------------------------------------------------------------------------------------------ the sketch the rules run on

const pt = (id: string, x: number, y: number) => ({ id, x, y });

/**
 * Lines l1 (p1-p2), l2 (p3-p4), l3 (p11-p3, p11 joined to p2 by k1) and l4 (p10-p16); circles c1 and c2; arcs r1 (p2 to p5), r4 (p5 to p17, meets r1 at p5),
 * r5 (p11 to p7, meets r1 at p2 only through the coincident constraint) and r2 and r3 (around the centre p14 of c2); ellipses e1 and e2; the elliptical arc
 * u1 (ends p9 and p10); open splines n1 (p5 to p10) and n3 (another number of knots), the closed spline n2; the conic o1 (p8 to p10).
 */
const sketch: SketchData = {
  points: [
    pt("p1", 0, 0), pt("p2", 10, 0), pt("p3", 30, 0), pt("p4", 40, 0), pt("p5", 10, 10), pt("p6", 50, 0), pt("p7", 50, 10), pt("p8", 20, 20), pt("p9", 30, 20), pt("p10", 40, 20),
    pt("p11", 10, 0), pt("p12", 0, 5), pt("p13", 0, 50), pt("p14", 20, 40), pt("p15", 60, 50), pt("p16", 45, 25), pt("p17", 20, 20), pt("p18", 70, 70), pt("p19", 80, 70),
  ],
  lines: [
    { id: "l1", p1: "p1", p2: "p2", construction: false },
    { id: "l2", p1: "p3", p2: "p4", construction: false },
    { id: "l3", p1: "p11", p2: "p3", construction: false },
    { id: "l4", p1: "p10", p2: "p16", construction: false },
  ],
  circles: [
    { id: "c1", center: "p12", radius: 4, construction: false },
    { id: "c2", center: "p14", radius: 3, construction: false },
  ],
  arcs: [
    { id: "r1", center: "p12", start: "p2", end: "p5", construction: false },
    { id: "r2", center: "p14", start: "p6", end: "p7", construction: false },
    { id: "r3", center: "p14", start: "p8", end: "p9", construction: false },
    { id: "r4", center: "p13", start: "p5", end: "p17", construction: false },
    { id: "r5", center: "p15", start: "p11", end: "p7", construction: false },
  ],
  ellipses: [
    { id: "e1", center: "p13", majorEnd: "p12", minorEnd: "p13", construction: false },
    { id: "e2", center: "p15", majorEnd: "p12", minorEnd: "p13", construction: false },
  ],
  ellipseArcs: [{ id: "u1", center: "p13", majorEnd: "p12", minorEnd: "p13", start: "p9", end: "p10", construction: false }],
  splines: [
    { id: "n1", degree: 3, poles: ["p5", "p8", "p9", "p10"], knots: [0, 1], mults: [4, 4], construction: false },
    { id: "n2", degree: 3, poles: ["p5", "p8", "p9", "p10"], knots: [0, 1], mults: [4, 4], periodic: true, construction: false },
    { id: "n3", degree: 3, poles: ["p5", "p8", "p9", "p10"], knots: [0, 1, 2], mults: [4, 1, 3], construction: false },
    { id: "n4", degree: 3, poles: ["p18", "p19", "p4", "p6"], knots: [0, 1], mults: [4, 4], construction: false },
  ],
  conics: [{ id: "o1", start: "p8", apex: "p9", end: "p10", rho: { value: 0.4 }, construction: false }],
  constraints: [{ id: "k1", kind: "coincident", refs: ["p11", "p2"] }],
};

const withState = <T extends object>(items: readonly T[] | undefined) => (items ?? []).map((item) => ({ ...item, state: "under" as const }));

/** The sketch view the tools look at: the data with the state every element has in a view. */
function viewOf(data: SketchData, extra: readonly GeometricConstraint[] = []): SketchView {
  return {
    ...new FakeEditor().view,
    points: withState(data.points),
    lines: withState(data.lines),
    circles: withState(data.circles),
    arcs: withState(data.arcs),
    ellipses: withState(data.ellipses),
    ellipseArcs: withState(data.ellipseArcs),
    splines: withState(data.splines),
    conics: withState(data.conics),
    constraints: [...data.constraints, ...extra].map((c) => ({ id: c.id, kind: c.kind as ConstraintKind, refs: [...c.refs], state: "ok" as const })),
  };
}

const view = viewOf(sketch);
const ref = (id: string): Ref => refOfId(id, view) ?? { id, kind: "point" };

/** The verdict of picking the ids one after the other: the first pick that does not fit, else true. */
function pick(tool: ConstraintToolId, ...ids: string[]): Verdict {
  const refs = ids.map(ref);
  for (let i = 0; i < refs.length; i += 1) {
    const verdict = judgePick(tool, refs.slice(0, i), refs[i]!, view);
    if (verdict !== true) return verdict;
  }
  return true;
}

/** What the tool makes of the ids, as [kind, references] or null. */
const made = (tool: ConstraintToolId, ...ids: string[]) => {
  const m = makeConstraint(tool, ids.map(ref), view);
  return m ? [m.kind, m.refs] : null;
};

// ------------------------------------------------------------------------------------------------ the rules per tool

describe("the six new tools are modules of the group Abhängigkeiten, in their fixed order", () => {
  it("registers tangent, midpoint, concentric, collinear, symmetric, curvature and the auto command after the eight", () => {
    const modules = drawTools.filter((m) => m.toolbar.group === "constraints");
    expect(modules.map((m) => m.id)).toEqual(["coincident", "horizontal", "vertical", "fix", "tangent", "parallel", "perpendicular", "equal", "pointOnCurve", "midpoint", "concentric", "collinear", "symmetric", "curvature", "auto"]);
    // The eight buttons are the most used ones (tangent among them); the rest are in the menu of the group.
    expect(Object.fromEntries(modules.filter((m) => m.toolbar.button !== true).map((m) => [m.id, m.glyph]))).toEqual({
      pointOnCurve: "cOnCurve",
      midpoint: "cMidpoint",
      concentric: "cConcentric",
      collinear: "cCollinear",
      symmetric: "cSymmetric",
      curvature: "cCurvature",
      auto: "cAuto",
    });
    for (const m of modules) expect([m.id, m.draws, m.repeatable, PRESETS.standard[`sketch:${m.id}`]]).toEqual([m.id, false, true, undefined]);
  });
});

describe("coincident and point on curve", () => {
  it("coincident joins two points, and makes a point on a curve of every kind from a point and a curve in either order", () => {
    expect(made("coincident", "p1", "p3")).toEqual(["coincident", ["p1", "p3"]]);
    for (const curve of ["l1", "c1", "r1", "e1", "u1", "n1", "o1"]) {
      expect([curve, made("coincident", "p1", curve)]).toEqual([curve, ["pointOnCurve", ["p1", curve]]]);
      expect([curve, made("coincident", curve, "p1")]).toEqual([curve, ["pointOnCurve", ["p1", curve]]]);
    }
  });

  it("refuses two curves, the same point twice, a text or an axis, without a notice", () => {
    expect(pick("coincident", "l1", "l2")).toBe(false);
    expect(pick("coincident", "p1", "p1")).toBe(false);
    expect(pick("coincident", "@axisU")).toBe(false);
    expect(pick("coincident", "p1", "@axisU")).toBe(false);
  });

  it("point on curve takes a point and a curve of every kind, not two points", () => {
    for (const curve of ["l1", "c1", "r1", "e1", "u1", "n1", "o1"]) expect([curve, made("pointOnCurve", curve, "p1")]).toEqual([curve, ["pointOnCurve", ["p1", curve]]]);
    expect(pick("pointOnCurve", "p1", "p2")).toBe(false);
    expect(pick("pointOnCurve", "l1", "c1")).toBe(false);
  });

  it("a point on fixed geometry alone is no constraint: the origin and a projected point say so", () => {
    expect(pick("coincident", "@origin", "@vertex:f2:end:a")).toBe("fixedConstraint");
    expect(pick("coincident", "@origin", "p1")).toBe(true);
    expect(made("coincident", "@origin", "@vertex:f2:end:a")).toBeNull();
  });
});

describe("horizontal, vertical, parallel and perpendicular keep their rules", () => {
  it("one line for horizontal and vertical; fixed geometry gets the notice; a point or an axis does not fit", () => {
    expect(made("horizontal", "l1")).toEqual(["horizontal", ["l1"]]);
    expect(made("vertical", "l2")).toEqual(["vertical", ["l2"]]);
    expect(pick("horizontal", "p1")).toBe(false);
    expect(pick("horizontal", "@axisU")).toBe(false);
    expect(pick("horizontal", "@edge:f2:end:ab")).toBe(false);
  });

  it("two lines, also an axis, never the same one twice and never two axes", () => {
    for (const tool of ["parallel", "perpendicular"] as const) {
      expect(made(tool, "l1", "l2")).toEqual([tool, ["l1", "l2"]]);
      expect(made(tool, "l1", "@axisV")).toEqual([tool, ["l1", "@axisV"]]);
      expect(made(tool, "@axisU", "l1")).toEqual([tool, ["@axisU", "l1"]]);
      expect(made(tool, "@axisU", "@axisV")).toBeNull();
      expect(pick(tool, "l1", "l1")).toBe(false);
      expect(pick(tool, "l1", "p1")).toBe(false);
    }
  });
});

describe("equal", () => {
  it("takes two of one family: lines, circles and arcs, ellipses and elliptical arcs", () => {
    expect(made("equal", "l1", "l2")).toEqual(["equal", ["l1", "l2"]]);
    expect(made("equal", "c1", "c2")).toEqual(["equal", ["c1", "c2"]]);
    expect(made("equal", "c1", "r1")).toEqual(["equal", ["c1", "r1"]]);
    expect(made("equal", "r1", "r2")).toEqual(["equal", ["r1", "r2"]]);
    expect(made("equal", "e1", "e2")).toEqual(["equal", ["e1", "e2"]]);
    expect(made("equal", "e1", "u1")).toEqual(["equal", ["e1", "u1"]]);
    expect(made("equal", "u1", "e2")).toEqual(["equal", ["u1", "e2"]]);
  });

  it("does not mix the families, and not the same element twice", () => {
    for (const [a, b] of [["l1", "c1"], ["l1", "r1"], ["c1", "e1"], ["r1", "u1"], ["l1", "e1"], ["n1", "n3"], ["o1", "o1"], ["l1", "l1"], ["c1", "c1"]] as const) expect([a, b, pick("equal", a, b)]).toEqual([a, b, false]);
    expect(pick("equal", "n1")).toBe(false);
    expect(pick("equal", "p1")).toBe(false);
  });
});

describe("fix", () => {
  it("takes a point or any curve the engine holds, not an axis, and says why fixed geometry does not fit", () => {
    for (const id of ["p1", "l1", "c1", "r1", "e1", "u1", "n1", "o1"]) expect([id, made("fix", id)]).toEqual([id, ["fix", [id]]]);
    expect(pick("fix", "@axisU")).toBe(false);
    expect(pick("fix", "@origin")).toBe("fixedConstraint");
    expect(pick("fix", "@edge:f2:end:ab")).toBe("fixedConstraint");
  });

  it("takes every element of a selection, none of them fixed geometry", () => {
    expect(constraintFromSelection("fix", ["p1", "l1", "r1"], view)).toEqual(["p1", "l1", "r1"]);
    expect(constraintFromSelection("fix", ["p1", "@origin"], view)).toBeNull();
    expect(constraintFromSelection("fix", [], view)).toBeNull();
  });
});

describe("tangent", () => {
  it("a line and a circle, arc, ellipse or elliptical arc anywhere; two of circle and arc anywhere", () => {
    for (const other of ["c1", "r1", "e1", "u1"]) expect([other, pick("tangent", "l2", other), pick("tangent", other, "l2")]).toEqual([other, true, true]);
    for (const [a, b] of [["c1", "c2"], ["c1", "r1"], ["r1", "r2"]] as const) expect([a, b, pick("tangent", a, b)]).toEqual([a, b, true]);
    expect(made("tangent", "c1", "l2")).toEqual(["tangent", ["c1", "l2"]]);
  });

  it("two lines and an ellipse next to anything but a line say why not", () => {
    expect(pick("tangent", "l1", "l2")).toBe("tangentTwoLines");
    for (const other of ["c1", "r1", "e2", "n1"]) expect([other, pick("tangent", "e1", other)]).toEqual([other, "tangentEllipse"]);
    expect(pick("tangent", "c1", "e1")).toBe("tangentEllipse");
    expect(pick("tangent", "r1", "e1")).toBe("tangentEllipse");
  });

  it("splines, conics and elliptical arcs only at an end point the two curves share (also through a coincident constraint)", () => {
    // n1 ends at p5 and p10: r1 ends at p5, l4 starts at p10, o1 and u1 end at p10.
    for (const other of ["r1", "l4", "o1", "u1"]) expect([other, pick("tangent", "n1", other), pick("tangent", other, "n1")]).toEqual([other, true, true]);
    expect(pick("tangent", "o1", "u1")).toBe(true);
    expect(pick("tangent", "n1", "l2")).toBe("tangentNoJoint");
    expect(pick("tangent", "n1", "r2")).toBe("tangentNoJoint");
    expect(pick("tangent", "o1", "l2")).toBe("tangentNoJoint");
    expect(pick("tangent", "n1", "n4")).toBe("tangentNoJoint");
    // A circle has no ends, a closed spline none either: no other second curve would help there, so it has a message of its own.
    expect(pick("tangent", "n1", "c1")).toBe("tangentNoJoint");
    expect(pick("tangent", "n2", "r1")).toBe("tangentClosedSpline");
    // r5 starts at p11, joined to p2 (the start of r1) by k1: they meet there, so they may be tangent... as two arcs, which is allowed anywhere.
    expect(pick("tangent", "r1", "r5")).toBe(true);
    // The same point through a coincident constraint for a spline: n1 ends at p10 and p16 is joined to it.
    const joined = viewOf(sketch, [{ id: "k9", kind: "coincident", refs: ["p16", "p5"] }]);
    expect(judgePick("tangent", [ref("n1")], ref("l4"), joined)).toBe(true);
    const separate = viewOf({ ...sketch, lines: [...sketch.lines, { id: "l9", p1: "p19", p2: "p18", construction: false }] });
    expect(judgePick("tangent", [ref("n1")], ref("l9"), separate)).toBe("tangentNoJoint");
    const through = viewOf({ ...sketch, lines: [...sketch.lines, { id: "l9", p1: "p19", p2: "p18", construction: false }] }, [{ id: "k9", kind: "coincident", refs: ["p18", "p5"] }]);
    expect(judgePick("tangent", [ref("n1")], ref("l9"), through)).toBe(true);
  });

  it("takes only curves, never the same one twice, and a pair needs the view for the end-point rule", () => {
    expect(pick("tangent", "p1")).toBe(false);
    expect(pick("tangent", "l1", "p1")).toBe(false);
    expect(pick("tangent", "c1", "c1")).toBe(false);
    expect(resolveConstraint("tangent", [ref("n1"), ref("r1")])).toBeNull();
    expect(resolveConstraint("tangent", [ref("n1"), ref("r1")], view)).toEqual(["n1", "r1"]);
  });
});

describe("midpoint", () => {
  it("a point and a line or an arc, in either order, the point first for the engine", () => {
    expect(made("midpoint", "p3", "l1")).toEqual(["midpoint", ["p3", "l1"]]);
    expect(made("midpoint", "l1", "p3")).toEqual(["midpoint", ["p3", "l1"]]);
    expect(made("midpoint", "r1", "p3")).toEqual(["midpoint", ["p3", "r1"]]);
  });

  it("not a circle, an ellipse, two lines or two points", () => {
    expect(pick("midpoint", "c1")).toBe(false);
    expect(pick("midpoint", "p1", "c1")).toBe(false);
    expect(pick("midpoint", "p1", "e1")).toBe(false);
    expect(pick("midpoint", "l1", "l2")).toBe(false);
    expect(pick("midpoint", "p1", "p2")).toBe(false);
    expect(pick("midpoint", "l1", "l1")).toBe(false);
  });
});

describe("concentric", () => {
  it("two of circle, arc, ellipse and elliptical arc", () => {
    for (const [a, b] of [["c1", "c2"], ["c1", "r2"], ["r1", "e1"], ["e1", "e2"], ["u1", "c2"]] as const) expect([a, b, made("concentric", a, b)]).toEqual([a, b, ["concentric", [a, b]]]);
  });

  it("not lines, splines or points, and two curves around one centre point say they are concentric already", () => {
    expect(pick("concentric", "l1")).toBe(false);
    expect(pick("concentric", "n1")).toBe(false);
    expect(pick("concentric", "c1", "l1")).toBe(false);
    expect(pick("concentric", "c1", "c1")).toBe(false);
    // c2, r2 and r3 are all around p14; e1 and u1 around p13.
    expect(pick("concentric", "c2", "r2")).toBe("concentricSameCentre");
    expect(pick("concentric", "r2", "r3")).toBe("concentricSameCentre");
    expect(pick("concentric", "e1", "u1")).toBe("concentricSameCentre");
  });
});

describe("collinear", () => {
  it("two different lines, or a line and an axis in either order, never two axes", () => {
    expect(made("collinear", "l1", "l2")).toEqual(["collinear", ["l1", "l2"]]);
    expect(made("collinear", "l1", "@axisU")).toEqual(["collinear", ["l1", "@axisU"]]);
    expect(made("collinear", "@axisV", "l2")).toEqual(["collinear", ["@axisV", "l2"]]);
    expect(made("collinear", "@axisU", "@axisV")).toBeNull();
    expect(pick("collinear", "@axisU", "@axisV")).toBe(false);
    expect(pick("collinear", "l1", "l1")).toBe(false);
    expect(pick("collinear", "l1", "c1")).toBe(false);
    expect(pick("collinear", "p1")).toBe(false);
  });
});

describe("symmetric", () => {
  it("two points, then a line, a centre line or an axis, or a point", () => {
    expect(made("symmetric", "p1", "p3", "l1")).toEqual(["symmetric", ["p1", "p3", "l1"]]);
    expect(made("symmetric", "p1", "p3", "@axisV")).toEqual(["symmetric", ["p1", "p3", "@axisV"]]);
    expect(made("symmetric", "p1", "p3", "p4")).toEqual(["symmetric", ["p1", "p3", "p4"]]);
    expect(pick("symmetric", "p1", "p3", "c1")).toBe(false);
  });

  it("two curves of one kind, then a line: the mirror comes last", () => {
    expect(made("symmetric", "c1", "c2", "l1")).toEqual(["symmetric", ["c1", "c2", "l1"]]);
    expect(made("symmetric", "r1", "r2", "@axisU")).toEqual(["symmetric", ["r1", "r2", "@axisU"]]);
    expect(made("symmetric", "l1", "l2", "l3")).toEqual(["symmetric", ["l1", "l2", "l3"]]);
    // A point is no mirror of two curves, and an axis is no first or second pick.
    expect(pick("symmetric", "c1", "c2", "p1")).toBe(false);
    expect(pick("symmetric", "@axisU")).toBe(false);
    expect(pick("symmetric", "p1", "@axisU")).toBe(false);
  });

  it("two curves must be of one kind; two splines also need the same number of poles and knots", () => {
    expect(pick("symmetric", "c1", "r1")).toBe(false);
    expect(pick("symmetric", "l1", "c1")).toBe(false);
    expect(pick("symmetric", "p1", "l1")).toBe(false);
    expect(pick("symmetric", "n1", "n4", "l1")).toBe(true);
    expect(pick("symmetric", "n1", "n3")).toBe(false);
  });

  it("no element is picked twice", () => {
    expect(pick("symmetric", "p1", "p1")).toBe(false);
    expect(pick("symmetric", "p1", "p3", "p1")).toBe(false);
    expect(pick("symmetric", "l1", "l2", "l1")).toBe(false);
  });

  it("a selection takes its mirror out wherever it stands", () => {
    expect(constraintFromSelection("symmetric", ["p1", "p3", "l1"], view)).toEqual(["p1", "p3", "l1"]);
    expect(constraintFromSelection("symmetric", ["l1", "p1", "p3"], view)).toEqual(["p1", "p3", "l1"]);
    expect(constraintFromSelection("symmetric", ["p1", "l1", "p3"], view)).toEqual(["p1", "p3", "l1"]);
    expect(constraintFromSelection("symmetric", ["p1", "p3"], view)).toBeNull();
  });
});

describe("curvature", () => {
  it("curves with ends that meet at an end point: arcs, splines, conics, elliptical arcs and a line next to a spline", () => {
    // r1 ends at p5 (also the start of r4 and of n1); n1 ends at p10 (also the start of l4 and the end of o1 and u1).
    for (const [a, b] of [["r1", "r4"], ["r1", "n1"], ["n1", "o1"], ["n1", "u1"], ["n1", "l4"], ["o1", "u1"]] as const) expect([a, b, pick("curvature", a, b), pick("curvature", b, a)]).toEqual([a, b, true, true]);
    expect(made("curvature", "r1", "n1")).toEqual(["curvature", ["r1", "n1"]]);
    // r1 and r5 meet only through the coincident constraint of p11 and p2.
    expect(pick("curvature", "r1", "r5")).toBe(true);
  });

  it("says why not for what has no ends, two lines, a line next to a bent curve, one curve twice and curves that do not meet", () => {
    expect(pick("curvature", "c1")).toBe("curvatureNoEnds");
    expect(pick("curvature", "e1")).toBe("curvatureNoEnds");
    expect(pick("curvature", "n2")).toBe("curvatureNoEnds");
    expect(pick("curvature", "r1", "c1")).toBe("curvatureNoEnds");
    expect(pick("curvature", "l1", "l2")).toBe("curvatureTwoLines");
    for (const bent of ["r1", "u1", "o1"]) expect([bent, pick("curvature", "l4", bent)]).toEqual([bent, "curvatureLineCurved"]);
    expect(pick("curvature", "r1", "r1")).toBe("curvatureSelf");
    expect(pick("curvature", "r1", "r2")).toBe("curvatureNoJoint");
    expect(pick("curvature", "n1", "l2")).toBe("curvatureNoJoint");
    expect(pick("curvature", "p1")).toBe(false);
    expect(pick("curvature", "r1", "p1")).toBe(false);
  });

  it("agrees with the rules of the editor: a pair that fits is no refusal there, and every notice is the code of the same name", () => {
    const ids = [...(sketch.lines ?? []), ...(sketch.arcs ?? []), ...(sketch.splines ?? []), ...(sketch.conics ?? []), ...(sketch.ellipseArcs ?? []), ...(sketch.circles ?? []), ...(sketch.ellipses ?? [])].map((c) => c.id);
    let fits = 0;
    for (const a of ids) {
      for (const b of ids) {
        // One curve twice is refused by both; which word they pick depends on the first pick of a curve without ends, so only different curves are compared.
        if (a === b) continue;
        const verdict = pick("curvature", a, b);
        let code: string | null = null;
        try {
          checkBundleConstraint(sketch, "curvature", [a, b]);
        } catch (e) {
          if (!(e instanceof Invalid)) throw e;
          code = e.code ?? null;
        }
        if (verdict === true) fits += 1;
        // A pair the tool takes is none the editor refuses; a pair the tool refuses with a notice is refused by the editor with the same code.
        expect([a, b, verdict === true ? null : typeof verdict === "string" ? verdict : code]).toEqual([a, b, code]);
      }
    }
    expect(fits).toBeGreaterThan(10);
  });
});

// ------------------------------------------------------------------------------------------------ the tools on a fake editor

/** A fake editor that also takes constraints away, so the tools that look at what is in the sketch (fix, curvature) see their own work. */
class SketchFake extends FakeEditor {
  override remove(ids: string[]): Promise<EditOutcome> {
    const out = super.remove(ids);
    if (!this.refuse("remove", [ids])) this.view = { ...this.view, constraints: this.view.constraints.filter((c) => !ids.includes(c.id)) };
    return out;
  }
}

const hitOf = (id: string): SketchHit => {
  const kind = { p: "point", l: "line", c: "circle", r: "arc", e: "ellipse", u: "ellipseArc", n: "spline", o: "conic" }[id[0]!] as string;
  return kind === "point" ? { kind: "point", id } : ({ kind, id, u: 0, v: 0 } as SketchHit);
};
const at = (id: string): Pointer => ({ x: 0, y: 0, at: [0, 0], hit: id === "@axisU" ? { kind: "axis", axis: "u" } : id === "@axisV" ? { kind: "axis", axis: "v" } : id === "@origin" ? { kind: "origin" } : hitOf(id), shift: false });

function toolSetup(id: ConstraintToolId, extra: readonly GeometricConstraint[] = []) {
  const editor = new SketchFake();
  editor.view = viewOf(sketch, extra);
  const notices: Notice[] = [];
  const actions: EditAction[] = [];
  const ctx: ToolContext = {
    view: () => editor.getView(),
    editor,
    run: (action, call) => {
      actions.push(action);
      return call();
    },
    done: vi.fn<() => void>(),
    selection: () => [],
    setSelection: () => undefined,
    editDimension: () => undefined,
    notify: (notice) => notices.push(notice),
    pxPerMm: () => PX_PER_MM,
  };
  const tool = new ConstraintTool(ctx, id);
  const constraints = () => editor.calls.filter((c) => c.name === "addConstraint").map((c) => c.args);
  return { editor, tool, notices, actions, constraints };
}

describe("a tool picks, asks for the next pick and ignores what does not fit", () => {
  it("the hint line follows the picks and goes back to the start when the constraint is made", async () => {
    const { tool, constraints } = toolSetup("tangent");
    expect(tool.prompt()).toBe("tangentFirst");
    await tool.down(at("l1"));
    expect(tool.prompt()).toBe("tangentSecond");
    expect(tool.inProgress()).toBe(true);
    expect(tool.highlight()).toEqual(["l1"]);
    await tool.down(at("c1"));
    expect(constraints()).toEqual([["tangent", ["l1", "c1"]]]);
    expect(tool.prompt()).toBe("tangentFirst");
    expect(tool.inProgress()).toBe(false);
  });

  it("a click on something that does not fit changes nothing and says why where it is not obvious", async () => {
    const { tool, notices, constraints } = toolSetup("tangent");
    await tool.down(at("l1"));
    await tool.down(at("l2"));
    expect(notices).toEqual(["tangentTwoLines"]);
    expect(tool.highlight()).toEqual(["l1"]);
    await tool.down(at("p1"));
    await tool.down(at("l1"));
    expect(notices).toEqual(["tangentTwoLines"]);
    expect(constraints()).toEqual([]);
    expect(tool.inProgress()).toBe(true);
  });

  it("the same for curvature: the notice is the sentence of the code", async () => {
    const { tool, notices, constraints } = toolSetup("curvature");
    await tool.down(at("c1"));
    expect(notices).toEqual(["curvatureNoEnds"]);
    expect(tool.inProgress()).toBe(false);
    await tool.down(at("l4"));
    await tool.down(at("r1"));
    expect(notices).toEqual(["curvatureNoEnds", "curvatureLineCurved"]);
    await tool.down(at("n1"));
    expect(constraints()).toEqual([["curvature", ["l4", "n1"]]]);
  });

  it("the hover is only what would be picked next (canTake), and it changes with every pick", async () => {
    const { tool } = toolSetup("tangent");
    expect(tool.canTake(hitOf("l1"))).toBe(true);
    expect(tool.canTake(hitOf("p1"))).toBe(false);
    expect(tool.canTake({ kind: "origin" })).toBe(false);
    await tool.down(at("l1"));
    expect([tool.canTake(hitOf("l2")), tool.canTake(hitOf("c1")), tool.canTake(hitOf("l1")), tool.canTake(hitOf("p1"))]).toEqual([false, true, false, false]);
  });

  it("coincident asks for a point first, then a point or a curve; the hint follows what was picked", async () => {
    const { tool, constraints } = toolSetup("coincident");
    expect(tool.prompt()).toBe("coincidentFirst");
    await tool.down(at("p1"));
    expect(tool.prompt()).toBe("coincidentAfterPoint");
    expect([tool.canTake(hitOf("p2")), tool.canTake(hitOf("c1")), tool.canTake(hitOf("p1"))]).toEqual([true, true, false]);
    await tool.down(at("c1"));
    expect(constraints()).toEqual([["pointOnCurve", ["p1", "c1"]]]);
    await tool.down(at("r1"));
    expect(tool.prompt()).toBe("coincidentAfterCurve");
    expect([tool.canTake(hitOf("p2")), tool.canTake(hitOf("l1"))]).toEqual([true, false]);
  });

  it("fixed geometry alone makes no constraint: the notice names it, nothing is picked", async () => {
    const { tool, notices, constraints } = toolSetup("horizontal");
    await tool.down(at("@edge:f2:end:ab"));
    await tool.down({ ...at("p1"), hit: { kind: "line", id: "@edge:f2:end:ab", u: 0, v: 0 } });
    expect(notices).toEqual(["fixedConstraint"]);
    expect(constraints()).toEqual([]);
  });

  it("symmetry asks for the mirror last and takes an axis", async () => {
    const { tool, constraints } = toolSetup("symmetric");
    await tool.down(at("p1"));
    expect(tool.prompt()).toBe("symmetricSecondPoint");
    await tool.down(at("p3"));
    expect(tool.prompt()).toBe("symmetricMirrorPoints");
    expect(tool.canTake(hitOf("c1"))).toBe(false);
    expect(tool.canTake({ kind: "axis", axis: "v" })).toBe(true);
    await tool.down(at("@axisV"));
    expect(constraints()).toEqual([["symmetric", ["p1", "p3", "@axisV"]]]);
    await tool.down(at("c1"));
    expect(tool.prompt()).toBe("symmetricSecondCurve");
    await tool.down(at("c2"));
    expect(tool.prompt()).toBe("symmetricMirrorCurves");
    await tool.down(at("l1"));
    expect(constraints().at(-1)).toEqual(["symmetric", ["c1", "c2", "l1"]]);
  });

  it("taking back (Esc, right mouse button) removes the last pick and leaves the tool and the earlier picks", async () => {
    const { tool } = toolSetup("symmetric");
    await tool.down(at("p1"));
    await tool.down(at("p3"));
    tool.cancelStep();
    expect(tool.highlight()).toEqual(["p1"]);
    expect(tool.prompt()).toBe("symmetricSecondPoint");
    expect(tool.inProgress()).toBe(true);
    tool.cancelStep();
    expect(tool.inProgress()).toBe(false);
    expect(tool.prompt()).toBe("symmetricFirst");
    tool.cancelStep();
    expect(tool.inProgress()).toBe(false);
  });
});

describe("fixing switches", () => {
  it("fixes what is free, and releases what is fixed in one undo step", async () => {
    const { editor, tool, notices, constraints } = toolSetup("fix");
    await tool.down(at("l1"));
    expect(constraints()).toEqual([["fix", ["l1"]]]);
    expect(editor.view.constraints.filter((c) => c.kind === "fix").map((c) => c.refs)).toEqual([["l1"]]);
    const stepsAfterFix = editor.undoSteps;
    await tool.down(at("l1"));
    expect(editor.calls.filter((c) => c.name === "remove")).toHaveLength(1);
    expect(editor.view.constraints.filter((c) => c.kind === "fix")).toEqual([]);
    expect(editor.undoSteps).toBe(stepsAfterFix + 1);
    expect(notices).toEqual(["fixReleased"]);
    expect(constraints()).toHaveLength(1);
  });

  it("a selection of several: all fixed releases all in one edit; mixed fixes only the free ones, in one undo step", async () => {
    const { editor } = toolSetup("fix");
    const [p, l, r] = ["p1", "l1", "r1"];
    const refs = { kind: "fix" as const, refs: [p, l, r] };
    await applyConstraint(editor, refs);
    // All three were free: one edit with three fix constraints (one request to the engine, one commit, one undo step).
    expect(editor.calls.filter((c) => c.name === "addConstraint")).toHaveLength(0);
    expect(editor.calls.filter((c) => c.name === "changeConstraints").map((c) => c.args)).toEqual([
      [{ remove: [], add: [{ kind: "fix", refs: ["p1"] }, { kind: "fix", refs: ["l1"] }, { kind: "fix", refs: ["r1"] }] }],
    ]);
    expect(editor.calls.filter((c) => c.name === "beginGroup")).toHaveLength(0);
    expect(editor.undoSteps).toBe(1);
    // Now all are fixed: they are released with one remove call.
    const notices: string[] = [];
    await applyConstraint(editor, refs, (n) => notices.push(n));
    expect(editor.calls.filter((c) => c.name === "remove")).toHaveLength(1);
    expect(editor.view.constraints.filter((c) => c.kind === "fix")).toEqual([]);
    expect(notices).toEqual(["fixReleased"]);
    // One of them fixed, two free: only the two free ones are fixed.
    await applyConstraint(editor, { kind: "fix", refs: [p] });
    const before = editor.calls.filter((c) => c.name === "changeConstraints").length;
    await applyConstraint(editor, refs);
    expect(editor.calls.filter((c) => c.name === "changeConstraints").slice(before).map((c) => c.args)).toEqual([
      [{ remove: [], add: [{ kind: "fix", refs: ["l1"] }, { kind: "fix", refs: ["r1"] }] }],
    ]);
  });

  it("an engine that refuses the fixes of several leaves the sketch as it was: one request, nothing committed, no undo step, nothing to take back", async () => {
    const { editor } = toolSetup("fix");
    const refusal: EditOutcome = { ok: false, reason: "rejected", problem: { code: "sketch_redundant", message: "x" }, conflicting: [], redundant: ["k1"] };
    editor.refuse = (name) => (name === "changeConstraints" ? refusal : undefined);
    const before = editor.view.constraints;
    const outcome = await applyConstraint(editor, { kind: "fix", refs: ["p1", "l1", "r1"] });
    expect(outcome).toEqual(refusal);
    expect(editor.view.constraints).toBe(before);
    expect(editor.calls.map((c) => c.name)).toEqual(["changeConstraints"]);
    expect(editor.undoSteps).toBe(0);
  });
});

describe("curvature replaces a tangent on the same pair", () => {
  const tangent: GeometricConstraint = { id: "k7", kind: "tangent", refs: ["n1", "r1"] };

  it("removes the tangent and adds the curvature as ONE edit and one undo step, explained for the curvature, and says so", async () => {
    const { editor, tool, notices } = toolSetup("curvature", [tangent]);
    await tool.down(at("r1"));
    await tool.down(at("n1"));
    expect(editor.calls.map((c) => c.name)).toEqual(["changeConstraints"]);
    expect(editor.calls[0]!.args).toEqual([{ remove: ["k7"], add: [{ kind: "curvature", refs: ["r1", "n1"] }], explain: 0 }]);
    expect(editor.undoSteps).toBe(1);
    expect(notices).toEqual(["curvatureReplacesTangent"]);
    expect(editor.view.constraints.map((c) => c.kind)).toEqual(["coincident", "curvature"]);
  });

  it("without a tangent on the pair it is one plain call, no group, no message", async () => {
    const { editor, tool, notices } = toolSetup("curvature", [{ id: "k7", kind: "tangent", refs: ["n1", "l4"] }]);
    await tool.down(at("r1"));
    await tool.down(at("n1"));
    expect(editor.calls.map((c) => c.name)).toEqual(["addConstraint"]);
    expect(notices).toEqual([]);
  });

  it("leaves the tangent untouched when the engine refuses the curvature: nothing committed, no undo step, the refusal is the outcome", async () => {
    const { editor, tool, notices, actions } = toolSetup("curvature", [tangent]);
    const refusal: EditOutcome = { ok: false, reason: "rejected", problem: { code: "sketch_unsupported", message: "x" }, conflicting: [], redundant: [] };
    editor.refuse = (name) => (name === "changeConstraints" ? refusal : undefined);
    await tool.down(at("r1"));
    await tool.down(at("n1"));
    expect(editor.calls.map((c) => c.name)).toEqual(["changeConstraints"]);
    expect(editor.undoSteps).toBe(0);
    expect(editor.view.constraints.map((c) => c.kind)).toEqual(["coincident", "tangent"]);
    expect(editor.view.constraints.find((c) => c.kind === "tangent")!.id).toBe("k7");
    expect(notices).toEqual([]);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ kind: "constraint", constraint: { kind: "curvature", refs: ["r1", "n1"] } });
  });
});

describe("selected elements get the constraint at once, with the same rules", () => {
  it("makes the kind a pair of references makes (a point and a curve on coincident is a point on a curve)", () => {
    expect(constraintMadeFromSelection("coincident", ["l1", "p1"], view)).toEqual({ kind: "pointOnCurve", refs: ["p1", "l1"] });
    expect(constraintMadeFromSelection("coincident", ["p1", "p2"], view)).toEqual({ kind: "coincident", refs: ["p1", "p2"] });
    expect(constraintMadeFromSelection("tangent", ["l2", "c1"], view)).toEqual({ kind: "tangent", refs: ["l2", "c1"] });
    expect(constraintMadeFromSelection("tangent", ["l1", "l2"], view)).toBeNull();
    expect(constraintMadeFromSelection("curvature", ["r1", "n1"], view)).toEqual({ kind: "curvature", refs: ["r1", "n1"] });
    expect(constraintMadeFromSelection("curvature", ["r1"], view)).toBeNull();
    expect(constraintMadeFromSelection("midpoint", ["l1", "p3"], view)).toEqual({ kind: "midpoint", refs: ["p3", "l1"] });
    expect(constraintMadeFromSelection("concentric", ["c1", "c2"], view)).toEqual({ kind: "concentric", refs: ["c1", "c2"] });
    expect(constraintMadeFromSelection("collinear", ["l1", "l2"], view)).toEqual({ kind: "collinear", refs: ["l1", "l2"] });
    expect(constraintMadeFromSelection("equal", ["e1", "u1"], view)).toEqual({ kind: "equal", refs: ["e1", "u1"] });
  });

  it("a selected axis is a line for parallel, perpendicular and symmetry", () => {
    expect(constraintMadeFromSelection("parallel", ["l1", "@axisU"], view)).toEqual({ kind: "parallel", refs: ["l1", "@axisU"] });
    expect(constraintMadeFromSelection("symmetric", ["p1", "p3", "@axisV"], view)).toEqual({ kind: "symmetric", refs: ["p1", "p3", "@axisV"] });
  });
});

// ------------------------------------------------------------------------------------------------ the session: hover, right-click, selection

describe("in a sketch session", () => {
  function start() {
    const editor = new SketchFake();
    editor.seed({ points: [["p1", 0, 0], ["p2", 40, 0], ["p3", 40, 30]], lines: [["l1", "p1", "p2"], ["l2", "p2", "p3"]], circles: [["c1", "p3", 5]] });
    const layer = new FakeLayer(editor);
    const session = new SketchSession({
      editor,
      layer,
      options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
      reject: () => Promise.resolve("cancel"),
      decimalComma: false,
    });
    const move = (u: number, v: number) => session.pointerMove(...px(u, v));
    const click = async (u: number, v: number) => {
      const [x, y] = px(u, v);
      session.pointerMove(x, y);
      await session.pointerDown(x, y);
      await session.pointerUp(x, y);
    };
    return { editor, layer, session, move, click };
  }

  it("lights up only what fits: after a line, another line does not light up, a circle does", async () => {
    const { layer, session, move, click } = start();
    session.setTool("tangent");
    move(20, 0);
    expect(layer.hover).toMatchObject({ kind: "line", id: "l1" });
    await click(20, 0);
    // The line is picked: it is not the next pick any more.
    expect(layer.hover).toBeNull();
    move(40, 15);
    expect(layer.hover).toBeNull();
    move(45, 30);
    expect(layer.hover).toMatchObject({ kind: "circle", id: "c1" });
    move(20, 0);
    expect(layer.hover).toBeNull();
  });

  it("the hint line says what is expected, a click on something else changes nothing and gives the reason", async () => {
    const { editor, session, click } = start();
    session.setTool("tangent");
    expect(session.getState().prompt).toBe("tangentFirst");
    await click(20, 0);
    expect(session.getState().prompt).toBe("tangentSecond");
    await click(40, 15);
    expect(session.getState().notice).toBe("tangentTwoLines");
    expect(session.getState().inProgress).toBe(true);
    expect(editor.calls.filter((c) => c.name === "addConstraint")).toEqual([]);
  });

  it("the right mouse button takes back the last pick, never leaves the tool, and does nothing when nothing is open", async () => {
    const { session, click } = start();
    session.setTool("symmetric");
    await click(0, 0);
    await click(40, 0);
    expect(session.cancelOpen()).toBe(true);
    expect(session.getState().prompt).toBe("symmetricSecondPoint");
    expect(session.cancelOpen()).toBe(true);
    expect(session.getState().prompt).toBe("symmetricFirst");
    expect(session.cancelOpen()).toBe(false);
    expect(session.getState().tool).toBe("symmetric");
  });

  it("Esc takes back one pick at a time too, then leaves the tool", async () => {
    const { session, click } = start();
    session.setTool("tangent");
    await click(20, 0);
    expect(session.escape()).toBe(true);
    expect(session.getState().tool).toBe("tangent");
    expect(session.getState().inProgress).toBe(false);
    expect(session.escape()).toBe(true);
    expect(session.getState().tool).toBe("select");
  });

  it("a selection that fits gets the constraint at once; a fixed element is released the same way", async () => {
    const { editor, session, click } = start();
    await click(20, 0);
    await click(45, 30).then(() => undefined);
    session.select(["l1", "c1"]);
    session.setTool("tangent");
    await vi.waitFor(() => expect(editor.calls.filter((c) => c.name === "addConstraint")).toHaveLength(1));
    expect(editor.calls.find((c) => c.name === "addConstraint")!.args).toEqual(["tangent", ["l1", "c1"]]);
    expect(session.getState().tool).toBe("select");
    session.select(["l1"]);
    session.setTool("fix");
    await vi.waitFor(() => expect(editor.calls.filter((c) => c.name === "addConstraint")).toHaveLength(2));
    session.select(["l1"]);
    session.setTool("fix");
    await vi.waitFor(() => expect(session.getState().notice).toBe("fixReleased"));
    expect(editor.calls.filter((c) => c.name === "remove")).toHaveLength(1);
  });
});

// ------------------------------------------------------------------------------------------------ the words

describe("the hints in both languages", () => {
  const picksOf = (ids: readonly string[]): Ref[][] => [[], ...ids.map((a) => [ref(a)]), ...ids.flatMap((a) => ids.map((b) => [ref(a), ref(b)])), ...ids.flatMap((a) => ids.map((b) => [ref(a), ref(b), ref("l1")]))];
  const ids = ["p1", "p2", "l1", "l2", "c1", "r1", "e1", "u1", "n1", "o1"];

  it("every prompt a tool can show has a text, and no text says 'Bedingung'", () => {
    const tools = drawTools.filter((m) => m.toolbar.group === "constraints" && m.id !== "auto").map((m) => m.id) as ConstraintToolId[];
    const seen = new Set<PromptId>();
    for (const id of tools) {
      for (const picks of picksOf(ids)) {
        const t = new ConstraintTool({ view: () => view } as unknown as ToolContext, id);
        // Feeding the picks in through the tool's own state: the prompt of the spec for these picks.
        (t as unknown as { picks: Ref[] }).picks = picks;
        seen.add(t.prompt());
      }
    }
    expect(seen.size).toBeGreaterThan(25);
    for (const language of ["de", "en"] as const) {
      for (const key of seen) {
        const text = lookup(catalogues[language], `sketch.prompt.${key}`);
        expect([language, key, text.trim() === "", /\{\w+\}/.test(text), /bedingung|bedingen/i.test(text)]).toEqual([language, key, false, false, false]);
      }
    }
  });

  it("the notices are there in both languages and the five of curvature say what the refusals of the editor say", () => {
    const notices = ["fixReleased", "curvatureReplacesTangent", "tangentTwoLines", "tangentNoJoint", "tangentClosedSpline", "tangentEllipse", "curvatureNoJoint", "curvatureNoEnds", "curvatureTwoLines", "curvatureLineCurved", "curvatureSelf", "concentricSameCentre"] as const;
    for (const language of ["de", "en"] as const) {
      for (const key of notices) {
        const text = lookup(catalogues[language], `sketch.notice.${key}`);
        expect([language, key, text.trim() === ""]).toEqual([language, key, false]);
        expect(/bedingung|bedingen/i.test(text)).toBe(false);
      }
      for (const code of ["curvatureNoJoint", "curvatureNoEnds", "curvatureTwoLines", "curvatureLineCurved", "curvatureSelf"] as const) {
        expect(lookup(catalogues[language], `sketch.notice.${code}`)).toBe(lookup(catalogues[language], `sketch.reject.invalidCode.${code}`));
      }
    }
  });

  it("the German hints speak to the user as 'du' and never call the constraints 'Bedingungen'", () => {
    for (const key of ["tangentNoJoint", "tangentTwoLines", "curvatureTwoLines"] as const) expect(lookup(catalogues.de, `sketch.notice.${key}`)).not.toMatch(/\bSie\b|\bIhr/);
  });
});

// ------------------------------------------------------------------------------------------------ what the engine answers today

describeUnless(skipUnlessNativeRelease, "the new kinds against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const empty = (over: Partial<SketchData>): SketchData => ({ points: [], lines: [], circles: [], constraints: [], ...over });
  const open = (data: SketchData) => openWith(data, realLink(engine));
  /** The constraint the tool makes of the ids on the editor's own view, applied like the tool applies it. */
  async function apply(s: Awaited<ReturnType<typeof open>>, tool: ConstraintToolId, ...ids: string[]): Promise<EditOutcome> {
    const view = s.editor.getView();
    const m = makeConstraint(tool, ids.map((id) => refOfId(id, view)!), view);
    if (!m) throw new Error(`The tool ${tool} makes no constraint of ${ids.join(", ")}.`);
    return applyConstraint(s.editor, m);
  }
  const at = (s: Awaited<ReturnType<typeof open>>, id: string) => s.now().points.find((p) => p.id === id)!;

  it("tangent: a line and a circle touch", async () => {
    const s = await open(empty({ points: [pt("p1", 0, 0), pt("p2", 10, 3), pt("p3", 5, 8)], lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }], circles: [{ id: "c1", center: "p3", radius: 3, construction: false }] }));
    expect(await apply(s, "tangent", "l1", "c1")).toEqual({ ok: true });
    const [a, b, c] = [at(s, "p1"), at(s, "p2"), at(s, "p3")];
    const distance = Math.abs((b.x - a.x) * (a.y - c.y) - (a.x - c.x) * (b.y - a.y)) / Math.hypot(b.x - a.x, b.y - a.y);
    expect(distance).toBeCloseTo(s.now().circles[0]!.radius, 6);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("midpoint: a point goes to the middle of a line", async () => {
    const s = await open(empty({ points: [pt("p1", 0, 0), pt("p2", 10, 0), pt("p3", 5, 3)], lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }] }));
    expect(await apply(s, "midpoint", "p3", "l1")).toEqual({ ok: true });
    const [a, b, m] = [at(s, "p1"), at(s, "p2"), at(s, "p3")];
    expect([m.x, m.y]).toEqual([(a.x + b.x) / 2, (a.y + b.y) / 2].map((v) => expect.closeTo(v, 8)));
  });

  it("concentric: two circles share their centre", async () => {
    const s = await open(empty({ points: [pt("p1", 0, 0), pt("p2", 7, 2)], circles: [{ id: "c1", center: "p1", radius: 3, construction: false }, { id: "c2", center: "p2", radius: 5, construction: false }] }));
    expect(await apply(s, "concentric", "c1", "c2")).toEqual({ ok: true });
    expect(Math.hypot(at(s, "p1").x - at(s, "p2").x, at(s, "p1").y - at(s, "p2").y)).toBeLessThan(1e-8);
  });

  it("collinear: two lines lie on one line", async () => {
    const s = await open(empty({ points: [pt("p1", 0, 0), pt("p2", 10, 0), pt("p3", 20, 4), pt("p4", 30, 9)], lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }, { id: "l2", p1: "p3", p2: "p4", construction: false }] }));
    expect(await apply(s, "collinear", "l1", "l2")).toEqual({ ok: true });
    const [a, b, c, d] = [at(s, "p1"), at(s, "p2"), at(s, "p3"), at(s, "p4")] as const;
    const cross = (q: typeof a) => (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
    expect(Math.abs(cross(c))).toBeLessThan(1e-7);
    expect(Math.abs(cross(d))).toBeLessThan(1e-7);
  });

  it("collinear: a line lies on the x axis (y = 0) and another on the y axis", async () => {
    const s = await open(empty({ points: [pt("p1", 0, 3), pt("p2", 10, 5), pt("p3", 4, 0), pt("p4", 6, 9)], lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }, { id: "l2", p1: "p3", p2: "p4", construction: false }] }));
    expect(await apply(s, "collinear", "l1", "@axisU")).toEqual({ ok: true });
    expect(at(s, "p1").y).toBeCloseTo(0, 7);
    expect(at(s, "p2").y).toBeCloseTo(0, 7);
    expect(await apply(s, "collinear", "@axisV", "l2")).toEqual({ ok: true });
    expect(at(s, "p3").x).toBeCloseTo(0, 7);
    expect(at(s, "p4").x).toBeCloseTo(0, 7);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("symmetric: two points are mirror images about a line, about an axis and about a point", async () => {
    // The mirror line is held (two fix constraints), so the points are what moves.
    const data = empty({
      points: [pt("p1", 10, 5), pt("p2", -8, 7), pt("p8", 0, -20), pt("p9", 0, 20), pt("p3", 3, 4), pt("p4", 5, -1), pt("p5", 1, 1)],
      lines: [{ id: "l1", p1: "p8", p2: "p9", construction: false }],
      constraints: [{ id: "k1", kind: "fix", refs: ["p8"] }, { id: "k2", kind: "fix", refs: ["p9"] }],
    });
    const s = await open(data);
    expect(await apply(s, "symmetric", "p1", "p2", "l1")).toEqual({ ok: true });
    expect(at(s, "p1").y).toBeCloseTo(at(s, "p2").y, 7);
    expect(at(s, "p1").x + at(s, "p2").x).toBeCloseTo(0, 7);
    const axis = await apply(s, "symmetric", "p3", "p4", "@axisU");
    expect(axis).toEqual({ ok: true });
    expect(at(s, "p3").x).toBeCloseTo(at(s, "p4").x, 7);
    expect(at(s, "p3").y + at(s, "p4").y).toBeCloseTo(0, 7);
    expect(await apply(s, "symmetric", "p1", "p5", "p3")).toEqual({ ok: true });
    expect(engine.schemaErrors).toEqual([]);
  });

  it("symmetric: two circles are mirror images about a line", async () => {
    const s = await open(
      empty({
        points: [pt("p1", 10, 5), pt("p2", -8, 7), pt("p8", 0, -20), pt("p9", 0, 20)],
        lines: [{ id: "l1", p1: "p8", p2: "p9", construction: false }],
        circles: [{ id: "c1", center: "p1", radius: 3, construction: false }, { id: "c2", center: "p2", radius: 4, construction: false }],
        constraints: [{ id: "k1", kind: "fix", refs: ["p8"] }, { id: "k2", kind: "fix", refs: ["p9"] }],
      }),
    );
    expect(await apply(s, "symmetric", "c1", "c2", "l1")).toEqual({ ok: true });
    const [c1, c2] = s.now().circles;
    expect(c1!.radius).toBeCloseTo(c2!.radius, 7);
    expect(at(s, "p1").y).toBeCloseTo(at(s, "p2").y, 7);
    expect(at(s, "p1").x + at(s, "p2").x).toBeCloseTo(0, 7);
  });

  it("point on curve takes an arc, an ellipse, a spline and a conic as the curve", async () => {
    const data = empty({
      points: [pt("p1", 0, 0), pt("p2", 10, 0), pt("p3", 0, 10), pt("p4", 30, 0), pt("p5", 40, 0), pt("p6", 30, 5), pt("p7", 60, 0), pt("p8", 66, 5), pt("p9", 70, 0), pt("p14", 4, 4), pt("p15", 33, 9), pt("p16", 12, 12), pt("p17", 64, 1), pt("p10", 80, 0), pt("p11", 90, 0), pt("p12", 80, 8), pt("p13", 85, 6)],
      arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }],
      ellipses: [{ id: "e1", center: "p4", majorEnd: "p5", minorEnd: "p6", construction: false }],
      conics: [{ id: "o1", start: "p7", apex: "p8", end: "p9", rho: { value: 0.4 }, construction: false }],
    });
    const s = await open(data);
    for (const [point, curve] of [["p14", "r1"], ["p15", "e1"], ["p17", "o1"]] as const) {
      expect([curve, await apply(s, "coincident", point, curve)]).toEqual([curve, { ok: true }]);
    }
    expect(s.now().constraints.filter((c) => c.kind === "pointOnCurve")).toHaveLength(3);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("equal takes two ellipses, an arc and a circle", async () => {
    const s = await open(
      empty({
        points: [pt("p1", 0, 0), pt("p2", 10, 0), pt("p3", 0, 5), pt("p4", 40, 0), pt("p5", 46, 0), pt("p6", 40, 3), pt("p7", 20, 20), pt("p8", 25, 20), pt("p9", 20, 25), pt("p10", 60, 20)],
        ellipses: [{ id: "e1", center: "p1", majorEnd: "p2", minorEnd: "p3", construction: false }, { id: "e2", center: "p4", majorEnd: "p5", minorEnd: "p6", construction: false }],
        arcs: [{ id: "r1", center: "p7", start: "p8", end: "p9", construction: false }],
        circles: [{ id: "c1", center: "p10", radius: 2, construction: false }],
      }),
    );
    expect(await apply(s, "equal", "e1", "e2")).toEqual({ ok: true });
    expect(await apply(s, "equal", "r1", "c1")).toEqual({ ok: true });
    expect(s.now().circles[0]!.radius).toBeCloseTo(Math.hypot(at(s, "p8").x - at(s, "p7").x, at(s, "p8").y - at(s, "p7").y), 7);
  });

  it("fix holds a point and each kind of curve, and a second use releases it in one undo step", async () => {
    const data = empty({
      points: [pt("p1", 0, 0), pt("p2", 10, 0), pt("p3", 0, 10), pt("p4", 30, 0), pt("p5", 40, 0), pt("p6", 30, 5), pt("p7", 60, 0), pt("p8", 66, 5), pt("p9", 70, 0), pt("p20", 5, 5)],
      arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }],
      ellipses: [{ id: "e1", center: "p4", majorEnd: "p5", minorEnd: "p6", construction: false }],
      conics: [{ id: "o1", start: "p7", apex: "p8", end: "p9", rho: { value: 0.4 }, construction: false }],
    });
    const s = await open(data);
    for (const id of ["p20", "r1", "e1", "o1"]) expect([id, await apply(s, "fix", id)]).toEqual([id, { ok: true }]);
    expect(s.now().constraints.filter((c) => c.kind === "fix")).toHaveLength(4);
    expect(await apply(s, "fix", "r1")).toEqual({ ok: true });
    expect(s.now().constraints.filter((c) => c.kind === "fix").map((c) => c.refs[0])).toEqual(["p20", "e1", "o1"]);
    expect(s.store.undo()).toBe(true);
    expect(s.now().constraints.filter((c) => c.kind === "fix")).toHaveLength(4);
    expect(engine.schemaErrors).toEqual([]);
  });

  /** The radius of curvature at the start of a cubic spline with clamped ends (poles P0..P3): |C'|^3 / |C' x C''| with C' = 3 (P1 - P0), C'' = 6 (P0 - 2 P1 + P2). */
  function splineStartRadius(s: Awaited<ReturnType<typeof open>>, poles: readonly string[]): number {
    const [p0, p1, p2] = [at(s, poles[0]!), at(s, poles[1]!), at(s, poles[2]!)] as const;
    const d1 = [3 * (p1.x - p0.x), 3 * (p1.y - p0.y)] as const;
    const d2 = [6 * (p0.x - 2 * p1.x + p2.x), 6 * (p0.y - 2 * p1.y + p2.y)] as const;
    return Math.hypot(...d1) ** 3 / Math.abs(d1[0] * d2[1] - d1[1] * d2[0]);
  }

  // r1 is the quarter circle around the origin from p2 to p3, n1 a spline from p3 on that runs on to the left; they are tangent at p3.
  const arcAndSpline = () =>
    empty({
      points: [pt("p1", 0, 0), pt("p2", 5, 0), pt("p3", 0, 5), pt("p4", -3, 5), pt("p5", -6, 8), pt("p6", -9, 8)],
      arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }],
      splines: [{ id: "n1", degree: 3, poles: ["p3", "p4", "p5", "p6"], knots: [0, 1], mults: [4, 4], construction: false }],
    });

  it("curvature: an arc and a spline run on with one curvature, and a tangent on the pair is replaced in one undo step", async () => {
    const s = await open(arcAndSpline());
    expect(await apply(s, "tangent", "r1", "n1")).toEqual({ ok: true });
    const kinds = () => s.now().constraints.map((c) => c.kind);
    expect(await apply(s, "curvature", "r1", "n1")).toEqual({ ok: true });
    expect(kinds()).toEqual(["curvature"]);
    const arcRadius = Math.hypot(at(s, "p3").x - at(s, "p1").x, at(s, "p3").y - at(s, "p1").y);
    expect(splineStartRadius(s, ["p3", "p4", "p5"])).toBeCloseTo(arcRadius, 5);
    // One undo brings the tangent back, and nothing else of the pair.
    expect(s.store.undo()).toBe(true);
    expect(kinds()).toEqual(["tangent"]);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("curvature on a pair without a tangent is one plain constraint; the same pair twice is refused as repeated", async () => {
    const s = await open(arcAndSpline());
    expect(await apply(s, "curvature", "r1", "n1")).toEqual({ ok: true });
    expect(s.now().constraints.map((c) => c.kind)).toEqual(["curvature"]);
    expect(await apply(s, "curvature", "n1", "r1")).toMatchObject({ ok: false, reason: "rejected", problem: { code: "sketch_redundant" } });
    expect(s.now().constraints.map((c) => c.kind)).toEqual(["curvature"]);
  });

  it("curvature: two arcs that meet get one centre", async () => {
    const data = empty({
      points: [pt("p1", 0, 0), pt("p2", 5, 0), pt("p3", 0, 5), pt("p4", 1, 4), pt("p5", -5, 9)],
      arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }, { id: "r2", center: "p4", start: "p3", end: "p5", construction: false }],
    });
    const s = await open(data);
    expect(await apply(s, "tangent", "r1", "r2")).toEqual({ ok: true });
    expect(await apply(s, "curvature", "r1", "r2")).toEqual({ ok: true });
    expect(Math.hypot(at(s, "p1").x - at(s, "p4").x, at(s, "p1").y - at(s, "p4").y)).toBeLessThan(1e-7);
    expect(s.now().constraints.map((c) => c.kind)).toEqual(["curvature"]);
  });

  it("curvature: an engine that refuses it (a radius that cannot hold with it) leaves the tangent where it was, in the sketch and in the undo steps", async () => {
    // The spline is held, its curvature radius at p3 is 4.5 mm; the arc has the radius 5 mm, tangent at p3 it can: curvature it cannot.
    const data = arcAndSpline();
    data.constraints.push(...["p3", "p4", "p5", "p6"].map((id, i) => ({ id: `k${i + 1}`, kind: "fix" as const, refs: [id] })));
    const s = await open(data);
    expect(await apply(s, "tangent", "r1", "n1")).toEqual({ ok: true });
    expect(await s.editor.addDimension("radius", ["r1"], mm(5), { x: 0, y: 0 })).toEqual({ ok: true });
    const before = s.now().constraints.map((c) => c.kind).sort();
    const tangent = s.now().constraints.find((c) => c.kind === "tangent")!;
    const snapshot = s.store.getSnapshot();
    const stepOfTangent = s.now().steps!.find((st) => st.members.includes(tangent.id))!;
    const outcome = await apply(s, "curvature", "r1", "n1");
    expect(outcome).toMatchObject({ ok: false, reason: "rejected", problem: { code: "sketch_conflicting" } });
    expect(s.now().constraints.map((c) => c.kind).sort()).toEqual(before);
    expect(s.now().constraints.some((c) => c.kind === "curvature")).toBe(false);
    // One edit, nothing committed: the very same document, the tangent with its own id and in its own step, no undo step made.
    expect(s.store.getSnapshot()).toBe(snapshot);
    expect(s.now().constraints.find((c) => c.kind === "tangent")).toEqual(tangent);
    expect(s.now().steps!.find((st) => st.members.includes(tangent.id))).toEqual(stepOfTangent);
    // The one undo takes the dimension (the step before), not an empty step of the refused edit.
    expect(s.store.undo()).toBe(true);
    expect(s.now().constraints.some((c) => c.id === tangent.id)).toBe(true);
    expect(s.now().constraints.some((c) => c.kind === "radius")).toBe(false);
    expect(engine.schemaErrors).toEqual([]);
  });
});
