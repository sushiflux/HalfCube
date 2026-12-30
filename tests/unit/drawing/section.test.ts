// The cutting line: what the engine is asked for it, how it follows the part, how it is put down point by point, and how it stands on the sheet.
import { describe, expect, it } from "vitest";
import { drawingProblems } from "../../../app/src/document/drawings.ts";
import type { Drawing, DrawingBodyRef, DrawingCut, DrawingHold, DrawingSheet, DrawingView, Vec3 } from "../../../app/src/document/types.ts";
import { paperView } from "../../../app/src/drawing/dimension.ts";
import { wholeOnSheet } from "../../../app/src/drawing/needs.ts";
import { VIEW_DIRECTIONS } from "../../../app/src/drawing/requests.ts";
import { acrossOf, cutLine, cutPoints, cutThrough, followCircle, followCut, holdOffset, sectionBasis, sectionLabel, sectionRequest, wholeEntries } from "../../../app/src/drawing/section.ts";
import type { SceneMark, SceneOwner } from "../../../app/src/drawing/types.ts";
import { basisOf, toView, type ViewPoint } from "../../../app/src/drawing/viewspace.ts";
import type { DrawingAnchorResult, DrawingShape } from "../../../app/src/engine/generated/protocol.ts";
import { commandProblems } from "../engine/helpers/schema.ts";
import { random } from "./flat-curves.ts";
import { drawingOf, measure, settings, words } from "./sheet-helpers.ts";

const BOX = { minU: 0, minV: 0, maxU: 219, maxV: 200 };
const right = { u: 1, v: 0 }, up = { u: 0, v: 1 };
const owner: SceneOwner = { kind: "view", id: "z2" };
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const SIDES = ["top", "front", "left", "right", "back", "bottom"] as const;

/** Whether the document would take this cut. */
const problemsOf = (cut: DrawingCut): string[] => {
  const plain = { shown: [], omitted: [], sight: [] };
  const views: DrawingView[] = [{ id: "z1", kind: "top", ...plain }, { id: "z2", kind: "section", from: "z1", letter: "A", cut, ...plain }];
  const sheet = { id: "z3", paper: "A3" as const, landscape: true, views, dimensions: [], title: {}, notes: [] };
  return drawingProblems({ format: 11, settings, drawings: [drawingOf(sheet)] });
};

describe("what the engine is asked", () => {
  it("a level line in the view from above looks to the back, as its arrows do, and gives the view from the front", () => {
    const { view, along, legs, whole } = sectionRequest("top", { along: right, legs: [{ at: 40 }] }, [2]);
    expect(view).toEqual({ ...VIEW_DIRECTIONS.front, hidden: true, smooth: true });
    expect([along, legs, whole]).toEqual([{ x: 1, y: 0, z: 0 }, [{ at: -40 }], [2]]);
    const back = sectionRequest("top", { along: right, flip: true, legs: [{ at: 40, to: 10 }, { at: -5 }] });
    expect(back.view).toEqual({ ...VIEW_DIRECTIONS.back, hidden: true, smooth: true });
    expect(back.legs).toEqual([{ at: 40, to: 10 }, { at: -5 }]);
    expect("whole" in back).toBe(false);
  });

  it.each(SIDES)("a line along an edge in the view %s gives exactly one of the six sides", (from) => {
    for (const along of [right, up, { u: -1, v: 0 }, { u: 0, v: -1 }]) for (const flip of [{}, { flip: true as const }]) {
      const basis = sectionBasis(from, { along, ...flip });
      const side = SIDES.find((s) => dot(VIEW_DIRECTIONS[s].towards, basis.towards) > 1 - 1e-12)!;
      // Zero and minus zero are the same direction.
      const plain = ({ x, y, z }: Vec3): Vec3 => ({ x: x + 0, y: y + 0, z: z + 0 });
      expect([basis.right, basis.up, basis.towards].map(plain)).toEqual([basisOf(side).right, basisOf(side).up, VIEW_DIRECTIONS[side].towards].map(plain));
    }
  });

  it("any line: the engine takes away what lies on the side of the eye, and what stays is what the arrows point at", () => {
    const next = random(9);
    for (let i = 0; i < 300; i++) {
      const from = SIDES[i % 6]!, a = next() * 2 * Math.PI, along = { u: Math.cos(a), v: Math.sin(a) }, at = next() * 100 - 50, to = next() * 50 - 25;
      const cut: DrawingCut = { along, ...(i % 2 ? { flip: true as const } : {}), legs: [{ at, to }, { at: at + 12 }] };
      const request = sectionRequest(from, cut), across = acrossOf(cut), { towards, up: high, right: side } = sectionBasis(from, cut);
      for (const [p, q] of [[towards, high], [towards, side], [high, side], [towards, request.along]] as const) expect(Math.abs(dot(p, q))).toBeLessThan(1e-12);
      expect(dot(towards, towards)).toBeCloseTo(1, 12);
      // A point of the model just behind and just before the line, judged from the picture and from the request.
      const model = { x: next() * 200 - 100, y: next() * 200 - 100, z: next() * 200 - 100 }, seen = toView(basisOf(from), model);
      const s = seen.u * along.u + seen.v * along.v, beside = seen.u * across.u + seen.v * across.v;
      const stays = (beside - (s < to ? at : at + 12)) * (cut.flip ? -1 : 1) > 0;
      const leg = dot(model, request.along) < request.legs[0]!.to! ? request.legs[0]! : request.legs[1]!;
      expect(dot(model, towards) < leg.at).toBe(stays);
      expect(commandProblems({ id: 1, type: "drawing.section", bodies: ["b1"], ...request })).toEqual([]);
    }
  });

  it("a slanted section is hardly turned: up in it is up in the side view it is nearest to", () => {
    const c = Math.cos(0.2), s = Math.sin(0.2);
    // Through the view from above everything stays upright; through the front view nearly level, the board is still seen as from above.
    expect(sectionBasis("top", { along: { u: c, v: s } }).up).toEqual({ x: 0, y: 0, z: 1 });
    const above = sectionBasis("front", { along: { u: c, v: s }, flip: true });
    expect([above.up.y, above.towards.z > 0.9]).toEqual([expect.closeTo(1, 12), true]);
  });

  it("the bodies that stay whole are named by their place; a body alone on its sheet is cut", () => {
    const bodies = [{ body: "b1", path: ["i1"], name: "" }, { body: "b1", path: ["i2"], name: "" }, { body: "b2", path: [], name: "" }];
    expect(wholeEntries([{ body: "b2" }, { body: "b1", path: ["i2"] }, { body: "b9" }, { body: "b2" }], bodies)).toEqual([1, 2]);
    expect(wholeEntries([{ body: "b2" }], bodies.slice(2))).toEqual([]);
    expect(wholeEntries(undefined, bodies)).toEqual([]);
  });

  it("on a sheet of one component a body stays whole when it is so at any place of it, also with tens of thousands of references", () => {
    const sheet = { target: { kind: "component", component: "h1" } } as DrawingSheet;
    const drawingWith = (whole: DrawingBodyRef[]) => ({ whole }) as unknown as Drawing;
    const next = random(11), pick = (n: number) => Math.floor(next() * n);
    const way = (most: number) => Array.from({ length: pick(most + 1) }, () => `i${pick(3)}`);
    for (let round = 0; round < 300; round++) {
      const all = Array.from({ length: 8 }, () => ({ body: `b${pick(3)}`, path: way(2), name: "" }));
      const entries = all.filter((e, i) => all.findIndex((o) => o.body === e.body && o.path.join() === e.path.join()) === i);
      const whole = Array.from({ length: pick(5) }, (): DrawingBodyRef => ({ body: `b${pick(3)}`, path: way(4) }));
      const isWhole = (e: (typeof entries)[number]) => whole.some((ref) => ref.body === e.body && ref.path!.length >= e.path.length && ref.path!.slice(ref.path!.length - e.path.length).join() === e.path.join());
      expect(wholeOnSheet(drawingWith(whole), sheet, entries as never)).toEqual(entries.length < 2 ? [] : entries.flatMap((e, i) => (isWhole(e) ? [i] : [])));
    }
    const many = Array.from({ length: 10_000 }, (_, i) => ({ body: `b${i % 10}`, path: [`i${i}`], name: "" }));
    const started = performance.now();
    expect(wholeOnSheet(drawingWith(Array.from({ length: 45_000 }, (_, i) => ({ body: `b${i % 10}`, path: ["i0", `i${i + 9000}`] }))), sheet, many as never)).toHaveLength(1000);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe("a line that hangs on the part", () => {
  const edge = { kind: "edge" as const, at: { body: "b1" }, edge: "e" };
  const hold = (u: number, v: number): DrawingHold => ({ anchor: edge, u, v });
  const ok = (shape: DrawingShape): DrawingAnchorResult => ({ state: "ok", shape });
  const top = basisOf("top");
  const hole = (x: number, y: number): DrawingShape => ({ kind: "circle", center: { x, y, z: 19 }, axis: { x: 0, y: 0, z: 1 }, radius: 4 });
  const cut: DrawingCut = { along: right, legs: [{ at: 40, to: 100, hold: hold(0, 0) }, { at: 70 }, ] };

  it("goes through the middle of a hole wherever that moves", () => {
    const { cut: now, states } = followCut(cut, top, [ok(hole(30, 55))]);
    expect(states).toEqual(["ok", "ok"]);
    expect(now).toEqual({ along: right, legs: [{ at: 55, to: 100, hold: hold(0, 0) }, { at: 70 }] });
    // Upright, the distance to the left of the line counts the other way.
    const upright: DrawingCut = { along: up, legs: [{ at: -30, hold: hold(5, 0) }] };
    expect(followCut(upright, top, [ok(hole(30, 55))]).cut.legs[0]!.at).toBe(-35);
  });

  it("stays where it was when what it hangs on is gone, not built or not answered yet, and says so", () => {
    for (const [answer, state] of [[{ state: "lost" }, "lost"], [{ state: "split", pieces: ["a", "b"] }, "lost"], [ok({ kind: "other" }), "lost"], [{ state: "notBuilt" }, "unknown"], [undefined, "pending"]] as [DrawingAnchorResult | undefined, string][]) {
      const followed = followCut(cut, top, [answer]);
      expect([followed.cut, followed.states]).toEqual([cut, [state, "ok"]]);
      const circle = { u: 1, v: 2, radius: 3, hold: hold(0, 0) };
      expect(followCircle(circle, top, answer)).toEqual({ circle, state });
    }
    expect(followCircle({ u: 1, v: 2, radius: 3 }, top, undefined).state).toBe("ok");
  });

  it("answers go to the held pieces in their order", () => {
    const three: DrawingCut = { along: right, legs: [{ at: 1, to: 1, hold: hold(0, 1) }, { at: 2, to: 3 }, { at: 3, hold: hold(0, 0) }] };
    expect(followCut(three, top, [ok(hole(0, 10)), ok(hole(0, 20))]).cut.legs.map((l) => l.at)).toEqual([11, 2, 20]);
  });

  it("an edge counts with its middle, a flat face across itself only, a round one with its axis", () => {
    const line: DrawingShape = { kind: "line", start: { x: 0, y: 10, z: 0 }, end: { x: 0, y: 30, z: 0 } };
    const face = (normal: Vec3): DrawingShape => ({ kind: "plane", at: { x: 7, y: 80, z: 3 }, normal });
    const axis: DrawingShape = { kind: "cylinder", at: { x: 7, y: 40, z: 9 }, axis: { x: 1, y: 0, z: 0 }, radius: 4 };
    const at = (shape: DrawingShape) => followCut(cut, top, [ok(shape)]);
    expect(at(line).cut.legs[0]!.at).toBe(20);
    expect(at(face({ x: 0, y: -1, z: 0 })).cut.legs[0]!.at).toBe(80);
    expect(at(axis).cut.legs[0]!.at).toBe(40);
    // Seen from its flat side or running along with the line, a face says nothing about where the line lies.
    for (const normal of [{ x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 0 }]) expect(at(face(normal)).states[0]).toBe("lost");
    // The centre of a circle takes from a face what it says, and keeps the rest.
    const circle = { u: 50, v: 60, radius: 9, hold: hold(0, 2) };
    expect(followCircle(circle, top, ok(face({ x: 0, y: 1, z: 0 })))).toEqual({ circle: { ...circle, u: 50, v: 82 }, state: "ok" });
    expect(followCircle(circle, top, ok(hole(3, 4))).circle).toEqual({ ...circle, u: 3, v: 6 });
  });

  it("what is stored when something is held puts the line back exactly where it was", () => {
    const next = random(3), shapes: DrawingShape[] = [hole(30, 55), { kind: "point", at: { x: 1, y: 2, z: 3 } }, { kind: "line", start: { x: 0, y: 0, z: 0 }, end: { x: 9, y: 3, z: 1 } }];
    for (const kind of SIDES) for (const shape of shapes) {
      const basis = basisOf(kind), a = next() * 6, along = { u: Math.cos(a), v: Math.sin(a) }, point = { u: next() * 90, v: next() * 90 }, across = acrossOf({ along });
      const own = { ...hold(0, 0), ...holdOffset(basis, shape, point)! }, at = point.u * across.u + point.v * across.v;
      expect(followCut({ along, legs: [{ at: 0, hold: own }] }, basis, [ok(shape)]).cut.legs[0]!.at).toBeCloseTo(at, 9);
      expect(followCircle({ u: 0, v: 0, radius: 1, hold: own }, basis, ok(shape)).circle).toMatchObject({ u: expect.closeTo(point.u, 9), v: expect.closeTo(point.v, 9) });
    }
    expect(holdOffset(top, { kind: "other" }, { u: 0, v: 0 })).toBeNull();
  });
});

describe("put down point by point", () => {
  const p = (u: number, v: number): ViewPoint => ({ u, v });

  it("two points outside of the part: straight, and it grows with the part", () => {
    expect(cutThrough([p(-4, 40), p(226, 40)], BOX)).toEqual({ along: right, legs: [{ at: 40 }] });
    expect(cutThrough([p(30, 230), p(30, -5)], BOX)).toEqual({ along: { u: 0, v: -1 }, legs: [{ at: 30 }] });
    expect(cutThrough([p(10, 40), p(100, 40)], BOX)).toEqual({ along: right, legs: [{ at: 40 }], start: 10, end: 100 });
  });

  it("further points go on or step across, whichever is the longer way, and never back", () => {
    const cut = cutThrough([p(-4, 40), p(60, 40), p(62, 120), p(130, 118), p(90, 121), p(130, 30), p(131, 60), p(230, 61)], BOX);
    expect(cut).toEqual({ along: right, legs: [{ at: 40, to: 60 }, { at: 120, to: 130 }, { at: 60 }] });
    expect(problemsOf(cut!)).toEqual([]);
  });

  it("no line from one place, and none of a step with nothing behind it", () => {
    expect(cutThrough([], BOX)).toBeNull();
    expect(cutThrough([p(3, 3), p(3, 3)], BOX)).toBeNull();
    expect(cutThrough([p(-4, 40), p(60, 40), p(60, 120)], BOX)).toEqual({ along: right, legs: [{ at: 40 }], end: 60 });
  });

  it("whatever is clicked, the document takes the line", () => {
    const next = random(12);
    for (let i = 0; i < 500; i++) {
      const cut = cutThrough(Array.from({ length: 2 + Math.floor(next() * 9) }, () => p(next() * 260 - 20, next() * 240 - 20)), BOX)!;
      expect({ cut, problems: problemsOf(cut) }).toEqual({ cut, problems: [] });
    }
  });
});

describe("on the sheet", () => {
  const view = paperView(BOX, 55, 152, 0.5);
  const wide = (marks: readonly SceneMark[]) => marks.flatMap((m) => (m.kind === "stroke" && m.width === 0.7 ? [m.curves] : []));
  const letters = (marks: readonly SceneMark[]) => marks.flatMap((m) => (m.kind === "text" ? [m] : []));
  const arrows = (marks: readonly SceneMark[]) => marks.flatMap((m) => (m.kind === "fill" ? [m.points[0]!] : []));

  it("a straight line runs 2 mm out over the part, with wide ends, arrows to the back and a letter outside of each", () => {
    const line = cutLine(owner, view, BOX, { along: right, legs: [{ at: 40 }] }, "A", measure);
    expect(line.points).toEqual([{ x: 53, y: 232 }, { x: 166.5, y: 232 }]);
    expect(wide(line.marks)).toEqual([[{ kind: "line", start: { x: 53, y: 232 }, end: { x: 59, y: 232 } }], [{ kind: "line", start: { x: 166.5, y: 232 }, end: { x: 160.5, y: 232 } }]]);
    expect(arrows(line.marks)).toEqual([{ x: 53, y: 223.5 }, { x: 166.5, y: 223.5 }]);
    const [first, last] = letters(line.marks) as [ReturnType<typeof letters>[0], ReturnType<typeof letters>[0]];
    expect([first.text, first.height, first.bold, last.text]).toEqual(["A", 5, true, "A"]);
    // Clear of the arrows, on the far side of the part.
    expect(line.letterBoxes[0]!.x + line.letterBoxes[0]!.width).toBeCloseTo(53 - 1.5, 9);
    expect(line.letterBoxes[1]!.x).toBeCloseTo(166.5 + 1.5, 9);
    for (const b of line.letterBoxes) expect([b.x >= line.box.x, b.y >= line.box.y, b.x + b.width <= line.box.x + line.box.width + 1e-9]).toEqual([true, true, true]);
    const other = cutLine(owner, view, BOX, { along: right, flip: true, legs: [{ at: 40 }] }, "A", measure);
    expect(arrows(other.marks).map((t) => t.y)).toEqual([240.5, 240.5]);
  });

  it("a step has wide corners, and no piece runs into the next one however short they are", () => {
    const cut: DrawingCut = { along: right, legs: [{ at: 40, to: 60 }, { at: 120, to: 64 }, { at: 60 }] };
    const { marks, points } = cutLine(owner, view, BOX, cut, "B", measure);
    expect(points.map((q) => [q.x, q.y])).toEqual([[53, 232], [85, 232], [85, 192], [87, 192], [87, 222], [166.5, 222]]);
    const corners = wide(marks).slice(2);
    expect(corners).toHaveLength(4);
    // Between the corners at 85 and 87 each takes half of the 2 mm there are.
    expect(corners[1]![1]).toEqual({ kind: "line", start: { x: 85, y: 192 }, end: { x: 86, y: 192 } });
    expect(corners[2]![0]).toEqual({ kind: "line", start: { x: 86, y: 192 }, end: { x: 87, y: 192 } });
  });

  it("a slanted line and an upright one: arrows across it, letters clear of it", () => {
    for (const a of [0.4, 1.2, Math.PI / 2, 2.5, 4]) {
      const along = { u: Math.cos(a), v: Math.sin(a) }, across = acrossOf({ along });
      const { marks, points, letterBoxes } = cutLine(owner, view, BOX, { along, legs: [{ at: across.u * 100 + across.v * 100 }] }, "AB", measure);
      const way = arrows(marks).map((t, i) => ({ x: t.x - points[i]!.x, y: t.y - points[i]!.y }));
      for (const w of way) expect([w.x, w.y]).toEqual([expect.closeTo(across.u * 8.5, 9), expect.closeTo(-across.v * 8.5, 9)]);
      // No corner of a letter comes nearer to the arrow than a millimetre.
      letterBoxes.forEach((b, i) => {
        const e = points[i]!, off = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([k, l]) => (b.x + k! * b.width - e.x) * along.u - (b.y + l! * b.height - e.y) * along.v);
        expect(Math.min(...off.map(Math.abs))).toBeGreaterThan(1);
        expect(new Set(off.map(Math.sign)).size).toBe(1);
      });
    }
  });

  it("the ends the user drew stay, and a part that became shorter than its steps keeps them all", () => {
    expect(cutPoints({ along: right, legs: [{ at: 40 }], start: 10, end: 90 }, BOX, 1)).toEqual([{ u: 10, v: 40 }, { u: 90, v: 40 }]);
    const small = { minU: 0, minV: 0, maxU: 50, maxV: 50 };
    expect(cutPoints({ along: right, legs: [{ at: 10, to: 70 }, { at: 20 }] }, small, 1).map((q) => q.u)).toEqual([-2, 70, 70, 72]);
  });

  it("is named after its letter", () => expect([sectionLabel(words, "A"), sectionLabel(words, "A", true), sectionLabel(words, null, true)]).toEqual(["Schnitt A–A", "Halbschnitt A–A", "Halbschnitt"]));
});
