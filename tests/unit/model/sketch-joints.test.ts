// "Two curves meet at an end point": the one rule of the application (model/sketch-joints.ts), the engine's (engine/src/sketch/sketch_system.hpp,
// curveJoint). The rule on plain data, what the sketch editor and the spline ends take from it, and one case against the real engine: the end
// where the engine holds a tangent of a D-shape is the one the application names.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import { checkBundleConstraint } from "../../../app/src/model/constraint-check.ts";
import { curveJoint, endPointsOf, JoinedPoints, shareEndPoint } from "../../../app/src/model/sketch-joints.ts";
import { tangentEnds } from "../../../app/src/model/sketch-shapes/spline.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { openWith } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

const pt = (id: string, x: number, y: number) => ({ id, x, y });
const empty = (over: Partial<SketchData>): SketchData => ({ points: [], lines: [], circles: [], constraints: [], ...over });
const k = (id: string, kind: "coincident" | "tangent" | "curvature" | "fix", refs: string[]) => ({ id, kind, refs });

/** A line l1 from a to b and an arc r1 (centre c) from s to e; where a, b, s and e lie does not matter to the rule. */
const lineAndArc = (constraints: SketchData["constraints"], ids: { s: string; e: string } = { s: "s", e: "e" }): SketchData =>
  empty({
    points: [pt("a", 0, 0), pt("b", 60, 0), pt("s", 0, 0), pt("e", 60, 0), pt("c", 30, 0), pt("m", 60, 0)],
    lines: [{ id: "l1", p1: "a", p2: "b", construction: false }],
    arcs: [{ id: "r1", center: "c", start: ids.s, end: ids.e, construction: false }],
    constraints,
  });

it("the ends of the curves that have some; none for a circle, an ellipse, a closed spline or an unknown id", () => {
  const sk = empty({
    points: [pt("a", 0, 0), pt("b", 1, 0), pt("c", 2, 0), pt("d", 3, 0)],
    lines: [{ id: "l1", p1: "a", p2: "b", construction: false }],
    circles: [{ id: "c1", center: "c", radius: 1, construction: false }],
    splines: [
      { id: "n1", degree: 3, poles: ["a", "b", "c", "d"], knots: [0, 1], mults: [4, 4], construction: false },
      { id: "n2", degree: 3, poles: ["a", "b", "c", "d"], knots: [0, 1], mults: [4, 4], periodic: true, construction: false },
    ],
  });
  expect(endPointsOf(sk, "l1")).toEqual(["a", "b"]);
  expect(endPointsOf(sk, "n1")).toEqual(["a", "d"]);
  for (const id of ["c1", "n2", "nope"]) expect(endPointsOf(sk, id)).toBeNull();
});

it("rule 1: the same point; the ends of the first curve in the order start, end", () => {
  // The line runs from b to a, the arc from a to b: both ends are shared.
  const sk = empty({
    points: [pt("a", 0, 0), pt("b", 60, 0), pt("c", 30, 0)],
    lines: [{ id: "l1", p1: "b", p2: "a", construction: false }],
    arcs: [{ id: "r1", center: "c", start: "a", end: "b", construction: false }],
  });
  expect(curveJoint(sk, "l1", "r1")).toEqual({ first: "b", second: "b" });
  expect(curveJoint(sk, "r1", "l1")).toEqual({ first: "a", second: "a" });
});

it("rule 2: the first direct coincident constraint of the sketch, whatever end comes first", () => {
  const ends = [k("j1", "coincident", ["b", "e"]), k("j2", "coincident", ["a", "s"])];
  expect(curveJoint(lineAndArc(ends), "l1", "r1")).toEqual({ first: "b", second: "e" });
  expect(curveJoint(lineAndArc([...ends].reverse()), "l1", "r1")).toEqual({ first: "a", second: "s" });
  // The constraint may name the two points in either order; the joint is told in the order of the curves asked about.
  expect(curveJoint(lineAndArc([k("j1", "coincident", ["e", "b"])]), "l1", "r1")).toEqual({ first: "b", second: "e" });
  expect(curveJoint(lineAndArc([k("j1", "coincident", ["e", "b"])]), "r1", "l1")).toEqual({ first: "e", second: "b" });
});

it("rule 3: a chain through a middle point and through @origin; the first pair in the order of the ends of the first curve", () => {
  const chains = [k("j1", "coincident", ["a", "@origin"]), k("j2", "coincident", ["s", "@origin"]), k("j3", "coincident", ["b", "m"]), k("j4", "coincident", ["m", "e"])];
  const sk = lineAndArc(chains);
  expect(curveJoint(sk, "l1", "r1")).toEqual({ first: "a", second: "s" });
  expect(curveJoint(sk, "r1", "l1")).toEqual({ first: "s", second: "a" });
  // Only the ends are joined.
  expect(curveJoint(lineAndArc(chains.slice(2)), "l1", "r1")).toEqual({ first: "b", second: "e" });
  expect(curveJoint(lineAndArc(chains.slice(2)), "r1", "l1")).toEqual({ first: "e", second: "b" });
});

it("no joint: no shared end, a curve without ends, a coincident constraint of other than two points", () => {
  expect(curveJoint(lineAndArc([]), "l1", "r1")).toBeNull();
  expect(shareEndPoint(lineAndArc([k("j1", "coincident", ["a", "m"])]), "l1", "r1")).toBe(false);
  expect(shareEndPoint(lineAndArc([k("j1", "coincident", ["b", "e"])]), "l1", "r1")).toBe(true);
  const withCircle = { ...lineAndArc([]), circles: [{ id: "c1", center: "c", radius: 5, construction: false }] };
  expect(curveJoint(withCircle, "l1", "c1")).toBeNull();
  expect(curveJoint(withCircle, "l1", "nope")).toBeNull();
});

it("the points that coincident constraints join are followed through chains, the same id is one place", () => {
  const joined = new JoinedPoints({ constraints: [k("j1", "coincident", ["a", "b"]), k("j2", "coincident", ["c", "b"]), k("j3", "coincident", ["x", "y"])] });
  expect(joined.same("a", "c")).toBe(true);
  expect(joined.same("a", "a")).toBe(true);
  expect(joined.same("a", "x")).toBe(false);
  expect(joined.same("y", "x")).toBe(true);
});

it("curvature on a pair that meets only through a chain is accepted, as the engine does", () => {
  // Two arcs: r1 and r2 meet at m only through two coincident constraints.
  const sk = empty({
    points: [pt("p1", 0, 0), pt("p2", 5, 0), pt("p3", 0, 5), pt("p4", 1, 4), pt("p5", -5, 9), pt("q", 0, 5), pt("z", 0, 5)],
    arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }, { id: "r2", center: "p4", start: "q", end: "p5", construction: false }],
    constraints: [k("j1", "coincident", ["p3", "z"]), k("j2", "coincident", ["z", "q"])],
  });
  expect(() => checkBundleConstraint(sk, "curvature", ["r1", "r2"])).not.toThrow();
  expect(() => checkBundleConstraint({ ...sk, constraints: [] }, "curvature", ["r1", "r2"])).toThrow(/share no end point/);
});

// ------------------------------------------------------------------------------------------------ the ends a tangent holds

/** An arc r1 (centre c, a to b) and a control point spline n1 that runs the other way (b to a): a D-shape that meets at both ends. */
function dShape(constraints: SketchData["constraints"] = []): SketchData {
  return empty({
    points: [pt("c", 0, 0), pt("a", 10, 0), pt("b", 0, 10), pt("p4", -8, 14), pt("p5", 14, -8)],
    arcs: [{ id: "r1", center: "c", start: "a", end: "b", construction: false }],
    splines: [{ id: "n1", degree: 3, poles: ["b", "p4", "p5", "a"], knots: [0, 1], mults: [4, 4], construction: false }],
    constraints,
  });
}

it("a tangent in a D-shape holds ONE end of the spline: the one at the joint, by the order of the references", () => {
  // [r1, n1]: the first end of the arc (a) is the spline's last pole; [n1, r1]: the first end of the spline (b) is the arc's end.
  expect(tangentEnds(dShape([k("t", "tangent", ["r1", "n1"])])).get("n1")).toEqual({ start: false, end: true });
  expect(tangentEnds(dShape([k("t", "tangent", ["n1", "r1"])])).get("n1")).toEqual({ start: true, end: false });
});

it("a tangent through coincident constraints holds the end at the joint of the chain rule; with no joint it holds none", () => {
  const sk = empty({
    points: [pt("c", 0, 0), pt("a", 10, 0), pt("b", 0, 10), pt("p4", -8, 14), pt("p5", 14, -8), pt("s", 0, 10), pt("e", 10, 0)],
    arcs: [{ id: "r1", center: "c", start: "s", end: "e", construction: false }],
    splines: [{ id: "n1", degree: 3, poles: ["b", "p4", "p5", "a"], knots: [0, 1], mults: [4, 4], construction: false }],
    constraints: [k("j1", "coincident", ["a", "e"]), k("j2", "coincident", ["b", "s"]), k("t", "tangent", ["r1", "n1"])],
  });
  // Direct constraints in the order of the sketch: a-e first, so the spline's last pole.
  expect(tangentEnds(sk).get("n1")).toEqual({ start: false, end: true });
  expect(tangentEnds({ ...sk, constraints: [sk.constraints[1]!, sk.constraints[0]!, sk.constraints[2]!] }).get("n1")).toEqual({ start: true, end: false });
  expect(tangentEnds({ ...sk, constraints: [sk.constraints[2]!] }).get("n1")).toBeUndefined();
});

// ------------------------------------------------------------------------------------------------ against the real engine

describeUnless(skipUnlessNativeRelease, "the joint the engine holds a tangent at is the one the application names (real engine)", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  // The arc is held; the control polygon of the spline has two free poles, one next to each end. A tangent at b makes p4 lie on the arc's
  // tangent at b (the line y = 10); a tangent at a makes p5 lie on the arc's tangent at a (the line x = 10).
  it.each([["r1", "n1"], ["n1", "r1"]] as const)("a D-shape of an arc and a spline, tangent with the references %s, %s", async (first, second) => {
    const held = [k("f1", "fix", ["c"]), k("f2", "fix", ["a"]), k("f3", "fix", ["b"])];
    const s = await openWith(dShape(held), realLink(engine));
    expect(await s.editor.addConstraint("tangent", [first, second])).toEqual({ ok: true });
    const now = s.now();
    const at = (id: string) => now.points.find((p) => p.id === id)!;
    const heldAtB = Math.abs(at("p4").y - 10) < 1e-6;
    const heldAtA = Math.abs(at("p5").x - 10) < 1e-6;
    // Exactly one end is held.
    expect([heldAtA, heldAtB].filter(Boolean)).toHaveLength(1);
    const joint = curveJoint(now, first, second)!;
    expect(joint.first).toBe(joint.second);
    expect(joint.first).toBe(heldAtA ? "a" : "b");
    // The marks of the spline's ends follow the same end.
    const marks = tangentEnds(now).get("n1")!;
    expect(marks).toEqual(heldAtA ? { start: false, end: true } : { start: true, end: false });
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a chain of coincident constraints: the application and the engine take the same joint", async () => {
    const sk = empty({
      points: [pt("c", 0, 0), pt("a", 10, 0), pt("b", 0, 10), pt("p4", -8, 14), pt("p5", 14, -8), pt("s", 0, 10), pt("e", 10, 0), pt("m", 10, 0)],
      arcs: [{ id: "r1", center: "c", start: "s", end: "e", construction: false }],
      splines: [{ id: "n1", degree: 3, poles: ["b", "p4", "p5", "a"], knots: [0, 1], mults: [4, 4], construction: false }],
      // The ends meet only through chains: a - m - e and b - s.
      constraints: [k("j1", "coincident", ["a", "m"]), k("j2", "coincident", ["m", "e"]), k("j3", "coincident", ["b", "s"]), k("f1", "fix", ["c"]), k("f2", "fix", ["a"]), k("f3", "fix", ["b"])],
    });
    const s = await openWith(sk, realLink(engine));
    expect(await s.editor.addConstraint("tangent", ["r1", "n1"])).toEqual({ ok: true });
    const now = s.now();
    const at = (id: string) => now.points.find((p) => p.id === id)!;
    const joint = curveJoint(now, "r1", "n1")!;
    // The arc's start s (joined to b) comes first: the joint is at b, the first pole of the spline.
    expect(joint).toEqual({ first: "s", second: "b" });
    expect(Math.abs(at("p4").y - 10)).toBeLessThan(1e-6);
    expect(Math.abs(at("p5").x - 10)).toBeGreaterThan(1);
  });
});
