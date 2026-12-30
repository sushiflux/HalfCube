// Centre lines the user sets: between two edges or axes, the mark of one round thing, their moving with the model, lost references and doubles.
import { describe, expect, it } from "vitest";
import type { DrawingCentre } from "../../../../app/src/document/types.ts";
import { centreDrawing, centreGeometry, centreMarks, isCentreRefusal, newCentreIssue, readCentre, type CentreContext, type CentreGeometry } from "../../../../app/src/drawing/by-hand/centre-lines.ts";
import type { Run } from "../../../../app/src/drawing/centre.ts";
import type { ViewLine } from "../../../../app/src/drawing/curves.ts";
import { basisOf } from "../../../../app/src/drawing/viewspace.ts";
import type { DrawingAnchorResult, DrawingShape } from "../../../../app/src/engine/generated/protocol.ts";
import { at, circleShape, cylinderShape, edge, face, lineShape, view } from "./shapes-of.ts";

const bodies = [{ body: "b1", path: [], name: "Platte" }];
const context = (over: Partial<CentreContext> = {}): CentreContext => ({ basis: basisOf("front"), lines: [], bodies, ...over });
const two = { a: edge("a"), b: edge("b") };

/** A side of the outline of a face, as a view draws it. */
const side = (name: string, x1: number, v1: number, x2: number, v2: number): ViewLine => ({
  curve: { kind: "line", start: { x: x1, y: v1 }, end: { x: x2, y: v2 } }, class: "outline", visible: true, entry: 0, name,
});

const line = (found: CentreGeometry | string): { a: { u: number; v: number }; b: { u: number; v: number } } => {
  if (typeof found === "string" || found.kind !== "line") throw new Error(`no line: ${JSON.stringify(found)}`);
  return found;
};

describe("between two references", () => {
  it("lies in the middle of two parallel edges and reaches over both", () => {
    const upright = line(centreGeometry(two, { a: lineShape(10, 0, 10, 30), b: lineShape(40, 50, 40, 20) }, context()));
    expect([upright.a, upright.b]).toEqual([{ u: 25, v: 0 }, { u: 25, v: 50 }]);
    const level = line(centreGeometry(two, { a: lineShape(0, 10, 60, 10), b: lineShape(80, 30, 20, 30) }, context()));
    expect([level.a, level.b]).toEqual([{ u: 0, v: 20 }, { u: 80, v: 20 }]);
  });

  it("follows slanted edges", () => {
    // The edges lie on v = u and v = u - 4; their ends are dropped onto the line v = u - 2 between them.
    const found = line(centreGeometry(two, { a: lineShape(0, 0, 10, 10), b: lineShape(4, 0, 14, 10) }, context()));
    expect(found.a.u).toBeCloseTo(1);
    expect(found.a.v).toBeCloseTo(-1);
    expect(found.b.u).toBeCloseTo(13);
    expect(found.b.v).toBeCloseTo(11);
  });

  it("refuses what has no middle", () => {
    const of = (a: DrawingShape, b: DrawingShape | undefined) => centreGeometry(two, { a, b }, context());
    expect(of(lineShape(0, 0, 0, 10), lineShape(5, 0, 6, 10))).toBe("notParallel");
    expect(of(lineShape(0, 0, 0, 10), lineShape(0, 20, 0, 30))).toBe("onePlace");
    expect(of(lineShape(0, 0, 0, 10), circleShape(20, 20, 3))).toBe("notStraight");
    expect(of(lineShape(0, 0, 0, 10), undefined)).toBe("notStraight");
  });

  it("lies between the axes of two holes seen from the side, as long as the facts say they are", () => {
    const up = { x: 0, y: 0, z: 1 };
    const rounds = [
      { axis: "z" as const, center: { x: 10, y: 0, z: 0 }, length: 20, radius: 4, inside: true, faces: ["h1"], edges: [] },
      { axis: "z" as const, center: { x: 30, y: 0, z: 5 }, length: 25, radius: 4, inside: true, faces: ["h2"], edges: [] },
    ];
    const found = line(centreGeometry({ a: face("h1"), b: face("h2") }, { a: cylinderShape(10, 0, 4, up), b: cylinderShape(30, 0, 4, up) }, context({ rounds })));
    expect([found.a, found.b]).toEqual([{ u: 20, v: 0 }, { u: 20, v: 30 }]);
  });

  it("takes the two sides of a round face as its outline", () => {
    const up = { x: 0, y: 0, z: 1 };
    const lines = [side("p", 6, 0, 6, 15), side("p", 14, 0, 14, 15), side("q", 100, 0, 100, 99)];
    const found = line(centreGeometry({ a: face("p", "low"), b: face("p", "high") }, { a: cylinderShape(10, 0, 4, up), b: cylinderShape(10, 0, 4, up) }, context({ lines })));
    expect([found.a, found.b]).toEqual([{ u: 10, v: 0 }, { u: 10, v: 15 }]);
  });
});

describe("the mark of one round thing", () => {
  const up = { x: 0, y: 0, z: 1 };
  const one = (shape: DrawingShape, anchor = edge("o"), over: Partial<CentreContext> = {}) => centreGeometry({ a: anchor }, { a: shape }, context(over));

  it("is a cross where it is seen as a circle", () => {
    expect(one(circleShape(20, 30, 5))).toEqual({ kind: "cross", u: 20, v: 30, r: 5 });
    expect(one(cylinderShape(20, 30, 5), face("o"))).toEqual({ kind: "cross", u: 20, v: 30, r: 5 });
  });

  it("is the axis where a hole is seen from the side, from the facts or from the sides the view draws", () => {
    const rounds = [{ axis: "z" as const, center: { x: 20, y: 0, z: 5 }, length: 10, radius: 4, inside: true, faces: ["o"], edges: [{ edge: "rim", shape: circleShape(20, 15, 4, up) }] }];
    expect(one(cylinderShape(20, 0, 4, up), face("o"), { rounds })).toEqual({ kind: "line", a: { u: 20, v: 5 }, b: { u: 20, v: 15 } });
    expect(one(circleShape(20, 15, 4, up), edge("rim"), { rounds })).toEqual({ kind: "line", a: { u: 20, v: 5 }, b: { u: 20, v: 15 } });
    expect(one(cylinderShape(20, 0, 4, up), face("o"), { lines: [side("o", 16, 7, 16, 12), side("o", 24, 9, 24, 14)] })).toEqual({ kind: "line", a: { u: 20, v: 7 }, b: { u: 20, v: 14 } });
  });

  it("is refused where nobody knows how long the axis is, or there is nothing round", () => {
    expect(one(cylinderShape(20, 0, 4, up), face("o"))).toBe("noLength");
    // A line of the face that is not one of its two sides tells nothing.
    expect(one(cylinderShape(20, 0, 4, up), face("o"), { lines: [side("o", 18, 0, 18, 9)] })).toBe("noLength");
    expect(one(circleShape(20, 15, 4, up), edge("rim"))).toBe("noLength");
    expect(one(lineShape(0, 0, 10, 0))).toBe("notRound");
    expect(one(circleShape(0, 0, 4, { x: 0, y: 0.6, z: 0.8 }))).toBe("notRound");
  });
});

describe("a stored centre line", () => {
  const centre: DrawingCentre = { id: "z5", view: "z1", a: edge("a"), b: edge("b") };
  const ok = (shape: DrawingShape): DrawingAnchorResult => ({ state: "ok", shape });

  it("moves with the model", () => {
    const before = readCentre(centre, context(), { a: ok(lineShape(0, 0, 0, 10)), b: ok(lineShape(20, 0, 20, 10)) });
    const after = readCentre(centre, context(), { a: ok(lineShape(0, 0, 0, 10)), b: ok(lineShape(50, 0, 50, 10)) });
    expect([before.state, line(before.geometry!).a.u, after.state, line(after.geometry!).a.u]).toEqual(["ok", 10, "ok", 25]);
  });

  it("is lost, unknown or not answered yet, and never drawn from something else", () => {
    const a = ok(lineShape(0, 0, 0, 10));
    expect(readCentre(centre, context(), undefined)).toEqual({ state: "pending" });
    expect(readCentre(centre, context(), { a })).toEqual({ state: "pending" });
    expect(readCentre(centre, context(), { a, b: { state: "lost" } })).toEqual({ state: "lost" });
    expect(readCentre(centre, context(), { a, b: { state: "split", pieces: ["x", "y"] } })).toEqual({ state: "lost" });
    expect(readCentre(centre, context(), { a, b: { state: "notBuilt" } })).toEqual({ state: "unknown" });
    expect(readCentre(centre, context({ bodies: [] }), { a, b: a })).toEqual({ state: "lost" });
    expect(readCentre(centre, context(), { a, b: ok(lineShape(0, 0, 10, 10)) })).toEqual({ state: "lost", refusal: "notParallel" });
  });
});

describe("on the paper", () => {
  const paper = view(2);
  const upright: CentreGeometry = { kind: "line", a: { u: 25, v: 0 }, b: { u: 25, v: 50 } };

  it("reaches a little beyond what it belongs to", () => {
    // The view begins at (50, 40) and is 100 mm of the model high, at 2:1.
    expect(centreDrawing(upright, paper)).toEqual({ runs: [{ horizontal: false, at: 100, from: 138, to: 242 }], slanted: [] });
    expect(centreDrawing({ kind: "line", a: { u: 0, v: 100 }, b: { u: 30, v: 100 } }, paper).runs).toEqual([{ horizontal: true, at: 40, from: 48, to: 112 }]);
    const slanted = centreDrawing({ kind: "line", a: { u: 0, v: 0 }, b: { u: 30, v: 30 } }, paper);
    expect(slanted.runs).toEqual([]);
    expect(slanted.slanted).toHaveLength(1);
    expect(centreDrawing({ kind: "cross", u: 10, v: 100, r: 5 }, paper).runs).toEqual([{ horizontal: true, at: 40, from: 58, to: 82 }, { horizontal: false, at: 70, from: 28, to: 52 }]);
  });

  it("is not added twice", () => {
    const made = { view: "z1", a: edge("a"), b: edge("b") };
    const drawing = centreDrawing(upright, paper);
    expect(newCentreIssue(made, drawing, [], [])).toBeNull();
    // The same references, the other way round and with their fields in another order.
    expect(newCentreIssue(made, drawing, [{ id: "z9", view: "z1", a: { edge: "b", at, kind: "edge" }, b: edge("a") }], [])).toBe("there");
    expect(newCentreIssue(made, drawing, [{ id: "z9", view: "z2", a: edge("a"), b: edge("b") }], [])).toBeNull();
    const automatic: Run[] = [{ horizontal: false, at: 100.1, from: 138, to: 200 }, { horizontal: false, at: 100, from: 200, to: 242 }];
    expect(newCentreIssue(made, drawing, [], automatic)).toBe("there");
    expect(newCentreIssue(made, drawing, [], automatic.slice(1))).toBeNull();
    expect(newCentreIssue(made, drawing, [], [{ horizontal: false, at: 101, from: 0, to: 999 }])).toBeNull();
    expect(newCentreIssue({ view: "z1", a: edge("o") }, centreDrawing({ kind: "cross", u: 0, v: 0, r: 0.3 }, paper), [], [])).toBe("tooSmall");
  });

  it("is drawn as a chain line that makes way for texts and does not lie on another one", () => {
    const owner = { kind: "view", id: "z1" } as const;
    const drawing = centreDrawing(upright, paper);
    const whole = centreMarks(owner, drawing, [], []);
    expect(whole).toHaveLength(1);
    expect(whole[0]!.dash).toHaveLength(4);
    expect(centreMarks(owner, drawing, [{ x: 95, y: 180, width: 10, height: 4 }], [])).toHaveLength(2);
    expect(centreMarks(owner, drawing, [], drawing.runs)).toEqual([]);
    expect(centreMarks(owner, centreDrawing({ kind: "line", a: { u: 0, v: 0 }, b: { u: 30, v: 30 } }, paper), [], [])).toHaveLength(1);
    expect(isCentreRefusal("notRound")).toBe(true);
  });
});
