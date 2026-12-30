// An auxiliary view: how it looks at a slanted face, that it follows the face, how far it is turned, and the arrow and the name on the sheet.
import { describe, expect, it } from "vitest";
import type { DrawingFacing, DrawingView, Vec3 } from "../../../app/src/document/types.ts";
import { auxiliaryBasis, auxiliaryName, auxiliaryRequest, facePlaces, facingArrow, followFacing, sideShowing, turnOf } from "../../../app/src/drawing/auxiliary.ts";
import { Taken, textBoxOf } from "../../../app/src/drawing/clear.ts";
import type { ViewLines } from "../../../app/src/drawing/curves.ts";
import { apart, boxesOverlap, paperView, type Segment } from "../../../app/src/drawing/dimension.ts";
import { lineCurve, stroke } from "../../../app/src/drawing/marks.ts";
import { VIEW_DIRECTIONS } from "../../../app/src/drawing/requests.ts";
import type { SceneMark, SceneOwner } from "../../../app/src/drawing/types.ts";
import { basisOfView, takesDimensions } from "../../../app/src/drawing/view-basis.ts";
import { basisOf, toView } from "../../../app/src/drawing/viewspace.ts";
import type { DrawingAnchorResult, DrawingShape } from "../../../app/src/engine/generated/protocol.ts";
import { commandProblems } from "../engine/helpers/schema.ts";
import { random } from "./flat-curves.ts";
import { measure, words } from "./sheet-helpers.ts";

const owner: SceneOwner = { kind: "view", id: "z2" };
const SIDES = ["top", "front", "left", "right", "back", "bottom"] as const;
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const at = (degrees: number): [number, number] => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
const face = { kind: "face" as const, at: { body: "b1" }, face: "f1" };
const plane = (normal: Vec3, point = v(0, 0, 0)): Extract<DrawingShape, { kind: "plane" }> => ({ kind: "plane", at: point, normal });

describe("how it looks at the face", () => {
  it("up stays up as in the view it is taken from; right becomes up when the face looks that way", () => {
    const [c, s] = at(30);
    const roof = auxiliaryBasis("front", v(0, -s, c));
    expect(dot(roof.up, v(0, c, s))).toBeCloseTo(1, 12);
    expect(dot(roof.right, v(1, 0, 0))).toBeCloseTo(1, 12);
    expect(auxiliaryBasis("front", v(0, 0, 1)).up).toEqual(basisOf("front").right);
    expect(auxiliaryBasis("top", v(0, -1, 0)).up).toEqual(basisOf("top").right);
  });

  it("any face in any view: three directions across each other, never mirrored, and a face on the plane in its true size", () => {
    const next = random(5);
    for (let i = 0; i < 300; i++) {
      const from = SIDES[i % 6]!, z = next() * 2 - 1, a = next() * 7, r = Math.sqrt(1 - z * z), towards = v(r * Math.cos(a), r * Math.sin(a), z);
      const basis = auxiliaryBasis(from, towards), { right, up } = basis;
      for (const [p, q] of [[right, up], [right, towards], [up, towards]] as const) expect(Math.abs(dot(p, q))).toBeLessThan(1e-9);
      expect([dot(right, right), dot(up, up)]).toEqual([expect.closeTo(1, 12), expect.closeTo(1, 12)]);
      expect(dot(v(right.y * up.z - right.z * up.y, right.z * up.x - right.x * up.z, right.x * up.y - right.y * up.x), towards)).toBeCloseTo(1, 9);
      expect(dot(up, basisOf(from).up)).toBeGreaterThanOrEqual(-1e-12);
      expect(commandProblems({ type: "drawing.views", id: 1, bodies: ["b1"], views: [auxiliaryRequest(basis)] })).toEqual([]);
    }
  });

  it("which side shows a face already", () => {
    for (const side of SIDES) expect(sideShowing(VIEW_DIRECTIONS[side].towards)).toBe(side);
    const [c, s] = at(0.01);
    expect(sideShowing(v(0, -s, c))).toBeNull();
    expect(sideShowing(v(0, -1e-9, 1))).toBe("top");
  });

  it("is measured in like any other view, and so is a detail of it", () => {
    const plain = { shown: [], omitted: [], sight: [] }, [c, s] = at(40);
    const views: DrawingView[] = [
      { ...plain, id: "z1", kind: "front" },
      { ...plain, id: "z2", kind: "auxiliary", from: "z1", letter: "A", facing: { face, last: v(0, -s, c) } },
      { ...plain, id: "z3", kind: "detail", from: "z2", letter: "Z", circle: { u: 0, v: 0, radius: 5 }, scale: { paper: 2, model: 1 } },
    ];
    expect(basisOfView(views[1]!, views)).toEqual(auxiliaryBasis("front", v(0, -s, c)));
    expect(basisOfView(views[2]!, views)).toEqual(basisOfView(views[1]!, views));
    expect(views.map((view) => takesDimensions(view, views))).toEqual([true, true, true]);
    expect(basisOfView(views[1]!, [views[1]!])).toBeNull();
    // On the face lengths are true: 50 mm up the slope are 50 mm in the picture.
    expect(toView(basisOfView(views[1]!, views)!, v(0, 50 * c, 50 * s)).v).toBeCloseTo(50, 9);
  });
});

describe("when the part changes", () => {
  const facing: DrawingFacing = { face, last: v(0, -0.6, 0.8) };

  it("looks where the face looks now", () => {
    const now = followFacing(facing, { state: "ok", shape: plane(v(0, -1.6, 1.2)) });
    expect(now).toEqual({ facing: { face, last: { x: 0, y: expect.closeTo(-0.8, 12), z: expect.closeTo(0.6, 12) } }, state: "ok" });
    expect(facing.last).toEqual(v(0, -0.6, 0.8));
  });

  it("keeps its last direction when the face is gone, in pieces, no longer flat, not built or not answered yet, and says so", () => {
    const round: DrawingShape = { kind: "cylinder", at: v(0, 0, 0), axis: v(1, 0, 0), radius: 4 };
    for (const [answer, state] of [[{ state: "lost" }, "lost"], [{ state: "split", pieces: ["a", "b"] }, "lost"], [{ state: "ok", shape: round }, "lost"], [{ state: "notBuilt" }, "unknown"], [undefined, "pending"]] as [DrawingAnchorResult | undefined, string][]) {
      expect(followFacing(facing, answer)).toEqual({ facing, state });
    }
  });
});

describe("how far it is turned", () => {
  it("not at all for a face that leans to the eye or away from it, by its slant for one that leans to the side", () => {
    const [c, s] = at(30);
    expect(turnOf("front", auxiliaryBasis("front", v(0, -s, c)))).toBe(0);
    // From the left a slope of 30 degrees is seen from its edge, falling to the right. Folded out it keeps that slant, and the view stands it upright: 60 to the left or right.
    expect(turnOf("left", auxiliaryBasis("left", v(0, -s, c)))).toBeCloseTo(-60, 9);
    expect(turnOf("left", auxiliaryBasis("left", v(0, s, c)))).toBeCloseTo(60, 9);
    expect(turnOf("front", auxiliaryBasis("front", v(0, 1, 0)))).toBe(0);
  });

  it("what lies across the arrow stands in both pictures, turned by exactly this angle", () => {
    const next = random(8);
    for (let i = 0; i < 200; i++) {
      const from = SIDES[i % 6]!, z = next() * 2 - 1, a = next() * 7, r = Math.sqrt(1 - z * z), towards = v(r * Math.cos(a), r * Math.sin(a), z);
      const mother = basisOf(from), basis = auxiliaryBasis(from, towards), turn = turnOf(from, basis);
      expect(turn > -180 && turn <= 180).toBe(true);
      const cross = v(mother.towards.y * towards.z - mother.towards.z * towards.y, mother.towards.z * towards.x - mother.towards.x * towards.z, mother.towards.x * towards.y - mother.towards.y * towards.x);
      const before = toView(mother, cross), now = toView(basis, cross), t = (turn * Math.PI) / 180;
      expect(now.u).toBeCloseTo(before.u * Math.cos(t) - before.v * Math.sin(t), 2);
      expect(now.v).toBeCloseTo(before.u * Math.sin(t) + before.v * Math.cos(t), 2);
    }
  });
});

describe("the arrow on the other view", () => {
  const BOX = { minU: 0, minV: 0, maxU: 100, maxV: 60 };
  const paper = paperView(BOX, 50, 80, 1);
  const line = (x1: number, y1: number, x2: number, y2: number, entry = 0, visible = true) => ({ curve: lineCurve(x1, y1, x2, y2), class: "sharp" as const, visible, entry, name: "e" });
  const lines = (...own: ReturnType<typeof line>[]): ViewLines => ({ trust: "exact", doubts: [], leftOut: [], box: BOX, lines: own });
  // In the view from the front a chamfer at the upper right corner, from (80, 60) to (100, 40).
  const slope = plane(v(Math.SQRT1_2, 0, Math.SQRT1_2), v(500, 3, -360)), front = basisOf("front");

  it("points at the middle of the longest line the face shows from its edge", () => {
    const all = lines(line(0, 60, 80, 60), line(80, 60, 85, 55), line(100, 40, 85, 55), line(70, 70, 130, 10, 1), line(60, 80, 140, 0, 0, false));
    const places = facePlaces(front, slope, all, 0);
    expect(places[0]).toEqual({ u: 92.5, v: 47.5 });
    // The others lie on the same line.
    expect(places.map((p) => p.u)).toEqual([92.5, 94.75, 90.25, 97, 88].map((n) => expect.closeTo(n, 9) as number));
    for (const p of places) expect(p.u + p.v).toBeCloseTo(140, 9);
    // No line of it is seen: a place inside the outline.
    expect(facePlaces(front, slope, lines(line(0, 0, 9, 0)), 0)).toEqual([{ u: 100, v: 0 }]);
    // A face that is not seen from its edge.
    expect(facePlaces(front, plane(v(0, -0.6, 0.8), v(30, 1, 20)), all, 0)).toEqual([{ u: 30, v: 20 }]);
  });

  it("points against the face from outside, its letter upright and clear of it", () => {
    const next = random(4);
    for (let i = 0; i < 100; i++) {
      const a = next() * 7, towards = v(Math.cos(a), 0, Math.sin(a)), arrow = facingArrow(owner, paper, front, towards, [{ u: 50, v: 30 }], "A", measure)!;
      const head = arrow.marks.find((m) => m.kind === "fill")!, shaft = arrow.marks.find((m) => m.kind === "stroke")!, letter = arrow.marks.find((m) => m.kind === "text")!;
      const touch = { x: 100, y: 110 }, tip = head.kind === "fill" ? head.points[0]! : touch, tail = shaft.kind === "stroke" && shaft.curves[0]!.kind === "line" ? shaft.curves[0]!.start : touch;
      expect([tip.x - touch.x, tip.y - touch.y]).toEqual([expect.closeTo(1.5 * Math.cos(a), 9), expect.closeTo(-1.5 * Math.sin(a), 9)]);
      expect([tail.x - touch.x, tail.y - touch.y]).toEqual([expect.closeTo(13.5 * Math.cos(a), 9), expect.closeTo(-13.5 * Math.sin(a), 9)]);
      expect(letter).toMatchObject({ text: "A", height: 5, bold: true });
      expect("upright" in letter).toBe(false);
      expect(arrow.crowded).toBe(false);
      // Above the arrow, or to the right of it.
      const middle = { x: arrow.letterBox.x + arrow.letterBox.width / 2, y: arrow.letterBox.y + 2.5 }, half = { x: (tip.x + tail.x) / 2, y: (tip.y + tail.y) / 2 };
      expect(middle.y < half.y + 3 || middle.x > half.x).toBe(true);
    }
  });

  it("the letter goes where nothing stands, and is told when there is no such place", () => {
    const free = facingArrow(owner, paper, front, v(1, 0, 0), [{ u: 100, v: 30 }], "A", measure)!;
    const there: SceneMark = stroke(owner, [lineCurve(free.letterBox.x - 5, free.letterBox.y + 2, free.letterBox.x + 9, free.letterBox.y + 2)]);
    const moved = facingArrow(owner, paper, front, v(1, 0, 0), [{ u: 100, v: 30 }], "A", measure, { taken: new Taken(measure, [there]) })!;
    expect(boxesOverlap(moved.letterBox, free.letterBox)).toBe(false);
    expect(moved.crowded).toBe(false);
    const full = Array.from({ length: 200 }, (_, i) => stroke(owner, [lineCurve(50, 40 + i, 250, 40 + i)]));
    expect(facingArrow(owner, paper, front, v(1, 0, 0), [{ u: 100, v: 30 }], "A", measure, { taken: new Taken(measure, full) })!.crowded).toBe(true);
  });

  it("goes along the face, then further off, where another sign points at the same place", () => {
    const at = [{ u: 100, v: 30 }, { u: 100, v: 50 }], touch = paper.at(100, 30), taken = new Taken(measure, []);
    const leader: Segment = [touch, { x: touch.x + 10, y: touch.y - 10 }], shelf: Segment = [leader[1], { x: touch.x + 30, y: touch.y - 10 }];
    const arrow = (places: typeof at, signs: Segment[]) => facingArrow(owner, paper, front, v(1, 0, 0), places, "A", measure, { taken, signs })!;
    const shaftOf = ({ marks }: ReturnType<typeof arrow>): Segment => {
      const c = marks[0]!.kind === "stroke" ? marks[0]!.curves[0]! : null;
      return c?.kind === "line" ? [c.start, c.end] : [touch, touch];
    };
    expect(arrow(at, []).at).toEqual(at[0]);
    // The other place lies 20 mm further up, beyond the shelf.
    const aside = arrow(at, [leader, shelf]);
    expect(aside.at).toEqual(at[1]);
    for (const s of [leader, shelf]) expect(apart(shaftOf(aside), s)).toBeGreaterThanOrEqual(3);
    // With a single place it stands off the face, clear of the other line.
    const off = arrow([at[0]!], [leader]);
    expect(off.at).toEqual(at[0]);
    expect(shaftOf(off)[1].x - touch.x).toBeGreaterThan(5);
    expect(apart(shaftOf(off), leader)).toBeGreaterThanOrEqual(3);
  });

  it("no arrow when the face looks straight at the eye or away from it", () => {
    for (const y of [1, -1]) expect(facingArrow(owner, paper, front, v(0, y, 0), [{ u: 0, v: 0 }], "A", measure)).toBeNull();
  });
});

describe("the name above it", () => {
  it("is the letter alone when it lies as it would fold out", () => {
    const { marks, width } = auxiliaryName(owner, 10, 20, "C", 0, words, measure);
    expect(marks).toEqual([expect.objectContaining({ kind: "text", text: "C", at: { x: 10, y: 20 }, height: 5 })]);
    expect(width).toBeCloseTo(measure("C", 5, true), 9);
  });

  it.each([[30, "30°", -1], [-22.5, "22,5°", 1], [180, "180°", -1], [-35.2644, "35,26°", 1]] as const)("turned by %s: letter, arrow bent that way, angle", (turn, written, side) => {
    const { marks, width } = auxiliaryName(owner, 10, 20, "C", turn, words, measure);
    expect(marks.map((m) => m.kind)).toEqual(["text", "stroke", "fill", "text"]);
    const [letter, bend, head, angle] = marks as [SceneMark, SceneMark, SceneMark, SceneMark];
    if (letter.kind !== "text" || bend.kind !== "stroke" || head.kind !== "fill" || angle.kind !== "text" || bend.curves[0]!.kind !== "arc") throw new Error("the marks");
    const arc = bend.curves[0]!;
    expect(angle.text).toBe(written);
    // Over the top, to the left counter-clockwise and to the right clockwise, and the head sits on the end.
    expect(Math.sign(head.points[0]!.x - arc.center.x)).toBe(side);
    expect(arc.clockwise ?? false).toBe(side > 0);
    expect(arc.end.y).toBeLessThan(20);
    expect(head.points[0]!.y).toBe(20);
    // From left to right without touching each other, and as wide as it says.
    const [a, b] = [textBoxOf(letter, measure), textBoxOf(angle, measure)];
    expect(a.x + a.width).toBeLessThan(arc.center.x - arc.radius);
    expect(b.x).toBeGreaterThan(arc.center.x + arc.radius);
    expect(b.x + b.width).toBeCloseTo(10 + width, 9);
  });
});
