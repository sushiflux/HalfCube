// A section whose line turns off once: what the engine is asked for its two parts, how the line follows the part and stands on the sheet, how the two pictures become one,
// and what may be measured in which part. The answers of the engine are stored (bent-answers.ts).
import { describe, expect, it } from "vitest";
import { drawingProblems } from "../../../app/src/document/drawings.ts";
import type { DrawingCut, DrawingHold, DrawingView, Vec3 } from "../../../app/src/document/types.ts";
import { armAt, armFrame, bentCentreRuns, bentSection, bentThrough, centreBeforeBend, isInArm, joinBent, linesOfArm, withinArm, type BentSection } from "../../../app/src/drawing/bend.ts";
import { pointsAlong } from "../../../app/src/drawing/clip.ts";
import type { FlatCurve, SectionLines, ViewLine } from "../../../app/src/drawing/curves.ts";
import { paperView } from "../../../app/src/drawing/dimension.ts";
import type { ViewFrame } from "../../../app/src/drawing/frames.ts";
import { hatchAreas, hatchPattern } from "../../../app/src/drawing/hatch.ts";
import { viewStrokes } from "../../../app/src/drawing/lines.ts";
import { behindBend, cutLine, cutPoints, followCut, sectionBasis, sectionRequest } from "../../../app/src/drawing/section.ts";
import type { BentJoin, SceneMark, SceneOwner } from "../../../app/src/drawing/types.ts";
import { basisOf, measureDimension, toView, type MeasuredGeometry } from "../../../app/src/drawing/viewspace.ts";
import type { DrawingAnchorResult, DrawingFactsResult, DrawingShape } from "../../../app/src/engine/generated/protocol.ts";
import { bentAnswer } from "../../fixtures/drawing/bent-answers.ts";
import { BENT_CASES, flangeHalf, onCircle, throughMiddle } from "../../fixtures/drawing/bent-parts.ts";
import { commandProblems } from "../engine/helpers/schema.ts";
import { surfaceOf } from "./bent-area.ts";
import { random } from "./flat-curves.ts";
import { drawingOf, measure, settings } from "./sheet-helpers.ts";

const BOX = { minU: -60, minV: -60, maxU: 60, maxV: 60 };
const right = { u: 1, v: 0 };
const SIDES = ["top", "front", "left", "right", "back", "bottom"] as const;
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const turned = (degrees: number, more: Partial<DrawingCut> = {}): DrawingCut => throughMiddle(onCircle(45, degrees), more);

/** Whether the document would take this line. */
const problemsOf = (cut: DrawingCut): string[] => {
  const plain = { shown: [], omitted: [], sight: [] };
  const views: DrawingView[] = [{ id: "z1", kind: "top", ...plain }, { id: "z2", kind: "section", from: "z1", letter: "A", cut, ...plain }];
  return drawingProblems({ format: 11, settings, drawings: [drawingOf({ id: "z3", paper: "A3", landscape: true, views, dimensions: [], title: {}, notes: [] })] });
};

describe("what the engine is asked", () => {
  it("before the bend it cuts at the line and takes away everything beyond, behind it the other way round", () => {
    const { first, second, join, cutsAt } = bentSection("top", { along: right, legs: [{ at: 7 }], bend: { at: 20, to: { u: 20, v: 50 } } }, [1])!;
    expect([first.along, first.legs, first.whole]).toEqual([{ x: 1, y: 0, z: 0 }, [{ at: -7, to: 20 }, { at: -1_000_000 }], [1]]);
    expect([second.along, second.legs, second.whole]).toEqual([{ x: 0, y: 1, z: 0 }, [{ at: -1_000_000, to: 7 }, { at: 20 }], [1]]);
    // From the front, and behind the quarter turn from the right.
    expect([first.view, second.view]).toEqual([
      { towards: { x: 0, y: -1, z: 0 }, up: { x: 0, y: 0, z: 1 }, hidden: true, smooth: true },
      { towards: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, hidden: true, smooth: true },
    ]);
    expect(join).toEqual({ second: { right: { x: 0, y: 1, z: 0 }, up: { x: 0, y: 0, z: 1 }, towards: { x: 1, y: 0, z: 0 } }, axis: "x", border: 20, first: "below", move: 13 });
    expect(cutsAt).toEqual({ first: -7, second: 20 });
  });

  it("in every view, for any line and angle: each part takes away its own side, and its places come to lie behind each other along the picture", () => {
    const next = random(31);
    const seen = new Set<string>();
    for (let i = 0; i < 600; i++) {
      const from = SIDES[i % 6]!, base = basisOf(from), a = next() < 0.3 ? (Math.floor(next() * 4) * Math.PI) / 2 : next() * 7, off = (1 + next() * 178) * (next() < 0.5 ? -1 : 1) * (Math.PI / 180);
      const along = { u: Math.cos(a), v: Math.sin(a) }, beside = next() * 60 - 30, at = next() * 60 - 30, long = 1 + next() * 50;
      const corner = { u: along.u * at - along.v * beside, v: along.v * at + along.u * beside }, on = { u: Math.cos(a + off), v: Math.sin(a + off) };
      const cut: DrawingCut = { along, legs: [{ at: beside }], bend: { at, to: { u: corner.u + on.u * long, v: corner.v + on.v * long } }, ...(next() < 0.5 ? { flip: true as const } : {}) };
      const { first, second, join, cutsAt } = bentSection(from, cut)!, before = sectionBasis(from, cut), behind = join.second;
      for (const [p, q] of [[behind.right, behind.up], [behind.up, behind.towards], [behind.towards, behind.right], [behind.towards, second.along]] as const) expect(Math.abs(dot(p, q))).toBeLessThan(1e-12);
      expect(dot(behind.towards, { x: behind.right.y * behind.up.z - behind.right.z * behind.up.y, y: behind.right.z * behind.up.x - behind.right.x * behind.up.z, z: behind.right.x * behind.up.y - behind.right.y * behind.up.x })).toBeCloseTo(1, 12);
      for (const request of [first, second]) expect(commandProblems({ id: 1, type: "drawing.section", bodies: ["b1"], ...request })).toEqual([]);
      const place = (u: number, v: number, w: number): Vec3 => ({ x: base.right.x * u + base.up.x * v + base.towards.x * w, y: base.right.y * u + base.up.y * v + base.towards.y * w, z: base.right.z * u + base.up.z * v + base.towards.z * w });
      const deep = next() * 40 - 20, way = next() * 80, across = join.axis === "x" ? "v" : "u", run = join.axis === "x" ? "u" : "v", forth = join.first === "below" ? 1 : -1;
      // A place on the line behind the bend, this far from it.
      const p = place(corner.u + on.u * way, corner.v + on.v * way, deep), picture = toView(behind, p);
      expect(picture.w).toBeCloseTo(cutsAt.second, 8);
      expect(dot(p, second.along) - second.legs[0]!.to!).toBeCloseTo(way, 8);
      expect(picture[run] + join.move).toBeCloseTo(join.border + forth * way, 8);
      // One before the bend, at the same height of the picture.
      const q = toView(before, place(corner.u - along.u * way, corner.v - along.v * way, deep));
      expect(q[run]).toBeCloseTo(join.border - forth * way, 8);
      expect(q[across]).toBeCloseTo(picture[across], 8);
      expect(q.w).toBeCloseTo(cutsAt.first, 8);
      // Both parts look to the same side of the line.
      const side = cut.flip ? -1 : 1, left = place(-on.v * side, on.u * side, 0);
      expect(dot(left, behind.towards)).toBeCloseTo(-1, 9);
      seen.add(`${join.axis} ${join.first}`);
    }
    expect(seen.size).toBe(4);
  });

  it("nothing for a line that no longer turns off, or has no bend; a straight one is asked as ever", () => {
    for (const to of [{ u: 0, v: 0 }, { u: 0.0005, v: 0 }, { u: 50, v: 0 }, { u: 50, v: 0.8 }, { u: -50, v: 0.8 }]) expect(bentSection("top", { along: right, legs: [{ at: 0 }], bend: { at: 0, to } })).toBeNull();
    for (const degrees of [1, 179, -1, -179]) expect(bentSection("top", turned(degrees))).not.toBeNull();
    const straight: DrawingCut = { along: right, legs: [{ at: 40 }] };
    expect([bentSection("top", straight), behindBend(straight), sectionRequest("top", straight).legs]).toEqual([null, null, [{ at: -40 }]]);
  });

  it("the stored answers belong to what is asked today", () => {
    for (const { name, from, cut, whole } of BENT_CASES) {
      const { first, second } = bentSection(from, cut, whole)!, { asked } = bentAnswer(name);
      expect({ name, asked: [first, second] }).toEqual({ name, asked });
    }
  });
});

describe("the line", () => {
  it("three clicks: along the first two, off at the second and through the third", () => {
    expect(bentThrough([{ u: -80, v: 0 }, { u: 0, v: 0 }, { u: 10, v: 45 }], BOX)).toEqual({ along: right, legs: [{ at: 0 }], bend: { at: 0, to: { u: 10, v: 45 } } });
    // An end inside of the part stays; the bend takes the place of the other one.
    expect(bentThrough([{ u: -50, v: 5 }, { u: 10, v: 5 }, { u: 10, v: -45 }], BOX)).toEqual({ along: right, legs: [{ at: 5 }], start: -50, bend: { at: 10, to: { u: 10, v: -45 } } });
    expect([bentThrough([{ u: 0, v: 0 }, { u: 9, v: 0 }], BOX), bentThrough([{ u: 0, v: 0 }, { u: 0, v: 0 }, { u: 9, v: 0 }], BOX)]).toEqual([null, null]);
    expect([bentThrough([{ u: 0, v: 0 }, { u: 9, v: 0 }, { u: 9, v: 0 }], BOX), bentThrough([{ u: 0, v: 0 }, { u: 9, v: 0 }, { u: 30, v: 0.1 }], BOX)]).toEqual(["near", "straight"]);
  });

  it("whatever is clicked, the document takes the line, and it can be asked for", () => {
    const next = random(17), p = () => ({ u: next() * 160 - 80, v: next() * 160 - 80 });
    let made = 0;
    for (let i = 0; i < 400; i++) {
      const cut = bentThrough([p(), p(), p()], BOX);
      if (!cut || typeof cut === "string") continue;
      made++;
      expect({ cut, problems: problemsOf(cut) }).toEqual({ cut, problems: [] });
      expect(bentSection("top", cut)).not.toBeNull();
    }
    expect(made).toBeGreaterThan(350);
  });

  const hold = (edge: string, u = 0, v = 0): DrawingHold => ({ anchor: { kind: "edge", at: { body: "b1" }, edge }, u, v });
  const hole = (x: number, y: number): DrawingAnchorResult => ({ state: "ok", shape: { kind: "circle", center: { x, y, z: 0 }, axis: { x: 0, y: 0, z: 1 }, radius: 4 } });
  const held: DrawingCut = { along: right, legs: [{ at: 0, hold: hold("a") }], bend: { at: 0, hold: hold("b"), to: { u: 20, v: 40 }, toHold: hold("c", 1, 0) } };

  it("follows what it hangs on: the piece first, then the bend, then the part behind it", () => {
    const { cut, states } = followCut(held, basisOf("top"), [hole(3, 6), hole(12, 99), hole(-30, 40)]);
    expect(cut).toEqual({ ...held, legs: [{ ...held.legs[0], at: 6 }], bend: { ...held.bend, at: 12, to: { u: -29, v: 40 } } });
    expect(states).toEqual(["ok", "ok", "ok"]);
    // Only what hangs on something is answered.
    const last: DrawingCut = { along: right, legs: [{ at: 1 }], bend: { at: 0, to: { u: 20, v: 40 }, toHold: hold("c") } };
    expect(followCut(last, basisOf("top"), [hole(5, 50)])).toEqual({ cut: { ...last, bend: { ...last.bend, to: { u: 5, v: 50 } } }, states: ["ok", "ok", "ok"] });
  });

  it("stays where it was when something is gone, not built or not answered, and says of which part", () => {
    const { cut, states } = followCut(held, basisOf("top"), [{ state: "lost" }, { state: "notBuilt" }, undefined]);
    expect([cut, states]).toEqual([held, ["lost", "unknown", "pending"]]);
  });

  it("is not asked for when its references bring it into one straight line, and is still drawn", () => {
    const { cut } = followCut(held, basisOf("top"), [hole(0, 0), hole(0, 0), hole(49, 0)]);
    expect(bentSection("top", cut)).toBeNull();
    expect(cutPoints(cut, BOX, 1)).toEqual([{ u: -62, v: 0 }, { u: 0, v: 0 }, { u: 62, v: 0 }]);
    const { cut: on } = followCut(held, basisOf("top"), [hole(0, 0), hole(0, 0), hole(-1, 0)]);
    expect([bentSection("top", on), cutPoints(on, BOX, 1).at(-1)]).toEqual([null, { u: 62, v: 0 }]);
  });

  const owner: SceneOwner = { kind: "cutLine", id: "z2", view: "z1" }, paper = paperView(BOX, 40, 40, 0.5);
  const wide = (marks: readonly SceneMark[]) => marks.flatMap((m) => (m.kind === "stroke" && m.width === 0.7 ? [m.curves] : []));

  it("on the sheet: wide at the ends and at the bend, an arrow across each part and the same letter twice", () => {
    for (const flip of [{}, { flip: true as const }]) for (const degrees of [30, 90, 120, 179, -45, -150]) {
      const cut = turned(degrees, flip), { marks, points, letterBoxes, crowded } = cutLine(owner, paper, BOX, cut, "A", measure);
      expect(points).toHaveLength(3);
      expect(wide(marks)).toHaveLength(3);
      expect([marks.flatMap((m) => (m.kind === "text" ? [m.text] : [])), crowded, letterBoxes.length]).toEqual([["A", "A"], false, 2]);
      const [first, second] = marks.flatMap((m) => (m.kind === "fill" ? [m.points[0]!] : [])), side = "flip" in flip ? -1 : 1, a = (degrees * Math.PI) / 180;
      expect([first!.x - points[0]!.x, first!.y - points[0]!.y]).toEqual([expect.closeTo(0, 9), expect.closeTo(-8.5 * side, 9)]);
      expect([second!.x - points[2]!.x, second!.y - points[2]!.y]).toEqual([expect.closeTo(-Math.sin(a) * 8.5 * side, 9), expect.closeTo(-Math.cos(a) * 8.5 * side, 9)]);
    }
  });

  it("runs out over the part behind the bend, or as far as it was drawn, and keeps a piece before a bend that moved past its start", () => {
    expect(cutPoints(turned(90), BOX, 0.5)).toEqual([{ u: -64, v: 0 }, { u: 0, v: 0 }, { u: 0, v: 64 }]);
    expect(cutPoints({ ...turned(90), start: -50, bend: { ...turned(90).bend!, end: 52 } }, BOX, 1)).toEqual([{ u: -50, v: 0 }, { u: 0, v: 0 }, { u: 0, v: 52 }]);
    expect(cutPoints({ ...turned(90), start: 5 }, BOX, 1)[0]).toEqual({ u: -2, v: 0 });
    // At a slant only to the edge of the view, not as far as its corners reach along the line.
    const slanted = cutPoints({ along: right, legs: [{ at: 0 }], bend: { at: 0, to: { u: 30, v: 60 } } }, BOX, 1).at(-1)!, long = 1 + 2 / Math.hypot(30, 60);
    expect([slanted.u, slanted.v]).toEqual([expect.closeTo(30 * long, 9), expect.closeTo(60 * long, 9)]);
    // The bend beyond the part: a short piece shows where the line goes on.
    expect(cutPoints({ along: right, legs: [{ at: 0 }], bend: { at: 0, to: { u: 0, v: 80 } } }, { ...BOX, maxV: -10 }, 1).at(-1)).toEqual({ u: 0, v: 2 });
  });
});

const joined = (name: string): { answer: ReturnType<typeof bentAnswer>; section: BentSection; lines: SectionLines } => {
  const answer = bentAnswer(name), section = bentSection(answer.from, answer.cut, answer.whole)!;
  return { answer, section, lines: joinBent(answer.first, answer.second, section.join, answer.whole) };
};
/** The lines that lie on the bend as a whole. */
const atBend = (lines: readonly ViewLine[], { axis, border }: BentJoin) => lines.filter(({ curve }) => curve.kind !== "point" && pointsAlong(curve, 0.01).every((p) => Math.abs(p[axis] - border) < 1e-4));
const reaches = (lines: readonly ViewLine[], axis: "x" | "y"): [number, number] => {
  const all = lines.flatMap((l) => pointsAlong(l.curve, 0.01).map((p) => p[axis]));
  return [Math.min(...all), Math.max(...all)];
};

describe("one picture out of two", () => {
  it("both parts in their true length beside each other, the cut faces as worked out by hand, and no line between them", () => {
    const { section: { join }, lines } = joined("flange");
    expect([lines.trust, lines.doubts, lines.leftOut]).toEqual(["exact", [], []]);
    expect(lines.box).toEqual({ minU: expect.closeTo(-60, 6), maxU: expect.closeTo(60, 6), minV: expect.closeTo(0, 6), maxV: expect.closeTo(30, 6) });
    expect(surfaceOf(lines.areas, "x", -Infinity, 0)).toBeCloseTo(flangeHalf(11), 5);
    expect(surfaceOf(lines.areas, "x", 0)).toBeCloseTo(flangeHalf(8), 5);
    const other = joined("flange from the other side");
    expect(surfaceOf(other.lines.areas)).toBeCloseTo(2 * flangeHalf(11), 5);
    // Looked at from the other side, the first part lies on the right.
    expect([join.first, other.section.join.first]).toEqual(["below", "above"]);
  });

  it.each(BENT_CASES.map((c) => c.name))("%s: exact, nothing on the bend, every line on its side", (name) => {
    const { section: { join }, lines } = joined(name);
    expect([lines.trust, atBend(lines.lines, join)]).toEqual(["exact", []]);
    const [low, high] = [join.axis === "x" ? lines.box!.minU : lines.box!.minV, join.axis === "x" ? lines.box!.maxU : lines.box!.maxV], real = reaches(lines.lines, join.axis);
    expect([low, high]).toEqual([expect.closeTo(real[0], 1), expect.closeTo(real[1], 1)]);
    for (const { curve } of lines.lines) {
      const along = pointsAlong(curve, 0.01).map((p) => p[join.axis] - join.border);
      expect(Math.min(...along) > -1e-4 || Math.max(...along) < 1e-4).toBe(true);
    }
  });

  it("a hole at the bend keeps its width and its depth", () => {
    const { lines } = joined("hole at the bend");
    // Without the blind hole of 16 by 20 and without the stepped one.
    const long = 50 + Math.min(50 / Math.cos((40 * Math.PI) / 180), 40 / Math.sin((40 * Math.PI) / 180));
    expect(surfaceOf(lines.areas)).toBeCloseTo(long * 30 - 16 * 20 - 10 * 30 - 8 * 8, 4);
  });

  it("a body that stays whole stands there once, cut off at the bend where it reaches over it", () => {
    const { answer, lines } = joined("screw at the bend");
    // The screw is entry 2: shaft of 10, head of 20.
    const screw = lines.lines.filter((l) => l.entry === 2 && l.visible && l.curve.kind === "line");
    expect(reaches(screw, "x")).toEqual([expect.closeTo(-10, 6), expect.closeTo(10, 6)]);
    const upright = screw.map((l) => l.curve as Extract<FlatCurve, { kind: "line" }>).filter((c) => Math.abs(c.start.x - c.end.x) < 1e-9).map((c) => Math.round(c.start.x * 1e3) / 1e3).sort((a, b) => a - b);
    expect(upright).toEqual([-10, -5, 5, 10]);
    expect(lines.areas.some((a) => answer.whole.includes(a.entry))).toBe(false);
  });

  it("what such a body hides of the cut ends at the bend as well, closed there", () => {
    const { answer, section: { join }, lines } = joined("pin over the bend");
    // The pin at 45 is 10 wide and stands 26 high; its part before the bend is 3 wide.
    const pin = answer.first.covers.filter((c) => c.entry === 4), cut = lines.covers.filter((c) => c.entry === 4);
    expect(surfaceOf(pin, "x", 43)).toBeGreaterThan(50);
    const before = cut.filter((c) => c.border.every((b) => pointsAlong(b, 0.01).every((p) => p.x <= join.border + 1e-6)));
    expect(before).toHaveLength(1);
    expect(surfaceOf(before)).toBeCloseTo(surfaceOf(pin, "x", -Infinity, 43), 6);
    for (const { border } of cut) {
      const ends = border.flatMap((c) => ("start" in c ? [c.start, c.end] : []));
      expect(ends.filter((p) => ends.filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-3).length % 2 !== 0)).toEqual([]);
    }
  });

  it("the hatching runs on over the bend: the lines of a body in both parts have one pattern", () => {
    const { lines } = joined("flange"), paper = paperView(lines.box!, 0, 0, 1);
    const { hatchings, failed } = hatchAreas(lines.areas, lines.covers, paper, hatchPattern);
    expect(failed).toEqual([]);
    const all = hatchings.map((h) => h.lines), step = hatchPattern(0).spacing;
    const off = all.flat().map(([p, q]) => {
      const l = Math.hypot(q.x - p.x, q.y - p.y), n = ((p.x - paper.at(0, 0).x) * (q.y - p.y) - (p.y - paper.at(0, 0).y) * (q.x - p.x)) / l;
      return Math.abs(n / step - Math.round(n / step));
    });
    expect(all.every((l) => l.length > 3)).toBe(true);
    expect(Math.max(...off)).toBeLessThan(1e-6);
  });

  it("no picture when one part was given up, and doubts and bodies left out of both", () => {
    const { answer: { first, second }, section: { join } } = joined("flange");
    const given: SectionLines = { ...second, trust: "none", lines: [], areas: [], covers: [], box: undefined, doubts: [{ reason: "timeLimit", count: 60_000, entries: [] }] };
    for (const [a, b] of [[first, given], [given, second]] as const) expect(joinBent(a, b, join)).toEqual({ trust: "none", doubts: given.doubts, leftOut: [], box: undefined, lines: [], areas: [], covers: [] });
    const unsure = (l: SectionLines, count: number, entry: number): SectionLines => ({ ...l, trust: "doubtful", doubts: [{ reason: "bodyLeftOut", count: 1, entries: [entry] }, { reason: "lineLost", count, entries: [0] }], leftOut: [{ entry, reason: "failed" }] });
    const both = joinBent(unsure(first, 2, 3), unsure(second, 5, 1), join);
    expect([both.trust, both.doubts, both.leftOut]).toEqual(["doubtful", [{ reason: "bodyLeftOut", count: 2, entries: [1, 3] }, { reason: "lineLost", count: 7, entries: [0] }], [{ entry: 1, reason: "failed" }, { entry: 3, reason: "failed" }]]);
    expect(joinBent(first, unsure(second, 1, 1), join).trust).toBe("doubtful");
  });

  it("a part that lies wholly on one side of the bend is still a picture", () => {
    const { answer: { first, second }, section: { join } } = joined("flange"), empty: SectionLines = { ...first, box: undefined, lines: [], areas: [], covers: [] };
    expect(joinBent(first, empty, join).box).toEqual(first.box);
    expect(joinBent(empty, second, join)).toMatchObject({ trust: "exact", box: { maxU: expect.closeTo(60, 6) } });
    expect(joinBent(empty, empty, join).box).toBeUndefined();
  });
});

describe("what belongs to one part", () => {
  const { section: { join }, lines, answer } = joined("ball beside its middle");

  it("a place of the picture, at the bend itself the first one", () => {
    expect(join.move).toBeCloseTo(4.68, 6);
    expect([armAt(join, { u: 0, v: 0 }), armAt(join, { u: join.border, v: 3 }), armAt(join, { u: 20, v: 0 })]).toEqual(["first", "first", "second"]);
    // As the second part sees it, the bend lies at 11.7 less 4.68.
    expect([isInArm(join, "second", { u: 7.02, v: 0 }), isInArm(join, "second", { u: 7, v: 0 }), isInArm(join, "first", { u: 11.71, v: 0 })]).toEqual([true, false, false]);
  });

  const frame = (of = joined("ball beside its middle")): ViewFrame => {
    const paper = paperView(of.lines.box!, 30, 40, 0.5);
    return { view: { id: "z2", kind: "section", shown: [], omitted: [], sight: [] }, basis: sectionBasis(of.answer.from, of.answer.cut), whole: of.lines, lines: of.lines, box: of.lines.box!, drawn: of.lines.box!, broken: null, holds: [], factor: 0.5, scale: { paper: 1, model: 2 }, papers: { lines: paper, model: paper } } as unknown as ViewFrame;
  };

  it("each part as a view of its own: its lines as the engine gave them, and a paper that puts them where the picture shows them", () => {
    const whole = frame(), one = armFrame(whole, join, "first"), two = armFrame(whole, join, "second");
    expect([one.whole!.lines.length, two.whole!.lines.length]).toEqual([answer.first.lines.length, answer.second.lines.length]);
    expect([one.basis, two.basis]).toEqual([whole.basis, join.second]);
    const [p, q] = [answer.second.lines[0]!, two.whole!.lines[0]!].map((l) => pointsAlong(l.curve, 0.01)[0]!);
    expect(q!.x).toBeCloseTo(p!.x, 9);
    const at = two.papers.model.at(q!.x, q!.y), seen = whole.papers.model.at(q!.x + join.move, q!.y);
    expect(at).toEqual({ x: expect.closeTo(seen.x, 9), y: expect.closeTo(seen.y, 9) });
    expect(two.papers.model.from(at)).toEqual({ u: expect.closeTo(q!.x, 9), v: expect.closeTo(q!.y, 9) });
    expect([one.box.maxU, two.box.minU]).toEqual([expect.closeTo(11.7, 9), expect.closeTo(7.02, 9)]);
    // Kept as long as the lines are the same: the sheet is built on every movement of the mouse.
    expect(armFrame(whole, join, "second").whole).toBe(two.whole);
    expect(lines.lines).toHaveLength(answer.first.lines.length + answer.second.lines.length);
  });

  const top = joined("flange").section.join, before = sectionBasis("top", turned(30));
  const at = (x: number, y: number, z = 0): DrawingShape => ({ kind: "point", at: { x, y, z } });
  const anchor = { kind: "vertex" as const, at: { body: "b1" }, vertex: "v" };
  const between = (arm: "first" | "second", a: DrawingShape, b: DrawingShape, axis: "horizontal" | "vertical" = "horizontal"): number | null => {
    const m = measureDimension({ kind: "distance", axis, a: anchor, b: anchor }, arm === "first" ? before : top.second, a, b)!;
    return withinArm(top, arm, m.geometry) && m.value;
  };

  it("a distance within a part is that on the real part; over the bend there is none", () => {
    const [x, y] = onCircle(45, 30), [p, q] = onCircle(60, 30);
    expect(between("second", at(x, y), at(p, q))).toBeCloseTo(15, 9);
    expect(between("second", at(0, 0), at(x, y))).toBeCloseTo(45, 9);
    expect(between("first", at(-45, 0), at(0, 0))).toBeCloseTo(45, 9);
    expect(between("first", at(-45, 0), at(x, y))).toBeNull();
    expect(between("second", at(-45, 0), at(x, y))).toBeNull();
    expect(between("second", at(x, y), at(x, y, 12), "vertical")).toBeCloseTo(12, 9);
  });

  it("extension lines begin before the bend, and a height beyond it is none", () => {
    const up: MeasuredGeometry = { kind: "linear", direction: { u: 0, v: 1 }, a: { u: 0, v: 0, span: [-60, 60] }, b: { u: -20, v: 12, span: [-60, -10] } };
    expect(withinArm(top, "first", up)).toEqual({ ...up, a: { u: 0, v: 0, span: [-60, 0] } });
    expect(withinArm(top, "second", up)).toBeNull();
    const level: MeasuredGeometry = { kind: "linear", direction: { u: 0, v: 1 }, a: { u: 0, v: 0 }, b: { u: 0, v: 12 } };
    expect([withinArm(top, "first", level), withinArm(top, "second", level)]).toEqual([level, level]);
  });

  it("a diameter where all of it lies in the part, or where the bend is its axis; a place that is pointed at only where it is", () => {
    const upright = { u: 0, v: 1 }, round = (u: number, r: number): MeasuredGeometry => ({ kind: "round", u, v: 0, r, along: upright });
    expect([withinArm(top, "first", round(-45, 5.5)), withinArm(top, "first", round(-3, 5.5)), withinArm(top, "first", round(45, 4))].map((g) => g !== null)).toEqual([true, false, false]);
    expect([withinArm(top, "first", round(0, 15)), withinArm(top, "second", round(0, 15))].map((g) => g !== null)).toEqual([true, true]);
    // An axis that runs along the part reaches across nothing.
    expect(withinArm(top, "first", { kind: "round", u: -3, v: 6, r: 5.5, along: right })).not.toBeNull();
    expect(withinArm(top, "first", { kind: "spot", u: -3, v: 6, other: { u: 3, v: 6 } })).toEqual({ kind: "spot", u: -3, v: 6 });
    expect(withinArm(top, "second", { kind: "spot", u: -3, v: 6, other: { u: 3, v: 6 } })).toEqual({ kind: "spot", u: 3, v: 6 });
    expect(withinArm(top, "second", { kind: "spot", u: -3, v: 6 })).toBeNull();
    const corner = (u: number, reach: [number, number]): MeasuredGeometry => ({ kind: "angle", sector: 0, u, v: 0, legs: [{ du: 1, dv: 0, reach }, { du: 0, dv: 1 }] });
    expect([withinArm(top, "first", corner(-20, [2, 9])), withinArm(top, "first", corner(-20, [30, 40])), withinArm(top, "first", corner(5, [2, 9]))].map((g) => g !== null)).toEqual([true, false, false]);
  });

  it("a centre line set by hand stands before the bend, or on it, and nowhere else", () => {
    const upright = (u: number) => centreBeforeBend(top, { kind: "line", a: { u, v: 0 }, b: { u, v: 12 } });
    expect([upright(-45), upright(0), upright(45)]).toEqual([true, true, false]);
    expect(centreBeforeBend(top, { kind: "line", a: { u: -20, v: 6 }, b: { u: 20, v: 6 } })).toBe(false);
    expect([-20, -3, 20].map((u) => centreBeforeBend(top, { kind: "cross", u, v: 6, r: 5 }))).toEqual([true, false, false]);
  });

  it("every hole gets its centre line once, before the bend, behind it and at the bend", () => {
    const of = joined("flange"), paper = paperView(of.lines.box!, 30, 40, 1);
    const strokes = viewStrokes({ id: "z2", kind: "section", shown: [], omitted: [], sight: [] }, of.lines, paper, [{ body: "b1", path: [], name: "" }]);
    const hole = ([x, y]: readonly [number, number], radius: number, length: number) => ({ axis: "z", center: { x, y, z: 0 }, radius, length, faces: [], edges: [] });
    const rounds = [hole([0, 0], 15, 30), hole(onCircle(45, 30), 4, 12), ...[0, 1, 2, 3, 4, 5].map((i) => hole(onCircle(45, i * 60), 5.5, 12))] as unknown as DrawingFactsResult["rounds"];
    const places = (runs: ReturnType<typeof bentCentreRuns>) => runs.map((r) => [r.horizontal, Math.round((r.at - 90) * 1e3) / 1e3 + 0]).sort((a, b) => Number(a[1]) - Number(b[1]));
    expect(places(bentCentreRuns(before, of.section.join, paper, strokes, rounds))).toEqual([[false, -45], [false, 0], [false, 45]]);
  });
});

it("tells the parts of a picture of many very large round lines without holding up the window", () => {
  const { join } = bentSection("top", { along: right, legs: [{ at: 0 }], bend: { at: 0, to: { u: 40, v: 40 } } })!;
  const lines = Array.from({ length: 3000 }, (_, i) => ({ entry: 0, name: `f${i}`, visible: true, class: "outline", curve: { kind: "circle", center: { x: join.border - 1.1e6, y: 0 }, radius: 1e6 - i } }) as unknown as ViewLine);
  const picture: SectionLines = { trust: "exact", doubts: [], leftOut: [], box: { minU: -2.1e6, minV: -1e6, maxU: 1e6, maxV: 1e6 }, lines, areas: [], covers: [] };
  const from = performance.now();
  expect([linesOfArm(picture, join, "first").lines.length, linesOfArm(picture, join, "second").lines.length]).toEqual([3000, 0]);
  expect(performance.now() - from).toBeLessThan(2000);
}, 60_000);
