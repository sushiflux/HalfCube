// A section that goes only as far as an axis: what the engine is asked, where the two halves meet, how the axis follows a hole, and when half a picture would mislead.
import { describe, expect, it } from "vitest";
import type { DrawingCut, DrawingHold } from "../../../app/src/document/types.ts";
import { paperView } from "../../../app/src/drawing/dimension.ts";
import { axisOn, isUneven, middleAxis, seamIssue, seamOf, seamStrokes, seenOnly, standsAlone } from "../../../app/src/drawing/half.ts";
import { cutLine, cutPoints, followCut, sectionBasis, sectionRequest } from "../../../app/src/drawing/section.ts";
import type { SceneOwner } from "../../../app/src/drawing/types.ts";
import { basisOf, toView } from "../../../app/src/drawing/viewspace.ts";
import type { DrawingAnchorResult, DrawingShape } from "../../../app/src/engine/generated/protocol.ts";
import { commandProblems } from "../engine/helpers/schema.ts";
import { random } from "./flat-curves.ts";
import { cornerSection } from "./section-answers.ts";
import { measure } from "./sheet-helpers.ts";

const BOX = { minU: 0, minV: 0, maxU: 200, maxV: 100 };
const right = { u: 1, v: 0 }, up = { u: 0, v: 1 };
const owner: SceneOwner = { kind: "view", id: "z2" };
const SIDES = ["top", "front", "left", "right", "back", "bottom"] as const;
const halfCut = (keep: "before" | "after", at = 100, more: Partial<DrawingCut> = {}): DrawingCut => ({ along: right, legs: [{ at: 40 }], half: { at, keep }, ...more });
const edge = { kind: "edge" as const, at: { body: "b1" }, edge: "e" };
const hold = (u: number, v: number): DrawingHold => ({ anchor: edge, u, v });
const ok = (shape: DrawingShape): DrawingAnchorResult => ({ state: "ok", shape });

describe("what the engine is asked", () => {
  it("one piece at the line and one in front of everything, on the side that stays whole", () => {
    expect(sectionRequest("top", halfCut("before")).legs).toEqual([{ at: 1_000_000, to: 100 }, { at: -40 }]);
    expect(sectionRequest("top", halfCut("after")).legs).toEqual([{ at: -40, to: 100 }, { at: 1_000_000 }]);
    for (const keep of ["before", "after"] as const) expect(commandProblems({ type: "drawing.section", id: 1, bodies: ["b1"], ...sectionRequest("top", halfCut(keep), [0]) })).toEqual([]);
  });

  it("in every view, level, upright and slanted, flipped or not: nothing of the whole side is taken away, and the seam lies where the axis is", () => {
    const next = random(21);
    let level = 0, upright = 0;
    for (let i = 0; i < 400; i++) {
      const from = SIDES[i % 6]!, a = i < 200 ? (Math.floor(next() * 4) * Math.PI) / 2 : next() * 7, along = { u: Math.cos(a), v: Math.sin(a) }, at = next() * 80 - 40, keep = i % 2 ? "before" as const : "after" as const;
      const cut: DrawingCut = { along, legs: [{ at: next() * 60 - 30 }], half: { at, keep }, ...(next() < 0.5 ? { flip: true as const } : {}) };
      const request = sectionRequest(from, cut), seam = seamOf(from, cut)!, section = sectionBasis(from, cut);
      if (seam.axis === "x") upright++;
      else level++;
      const model = { x: next() * 400 - 200, y: next() * 400 - 200, z: next() * 400 - 200 }, seen = toView(basisOf(from), model), place = seen.u * along.u + seen.v * along.v;
      const whole = keep === "before" ? place < at : place > at, picture = toView(section, model), on = seam.axis === "x" ? picture.u : picture.v;
      expect(seam.uncut === "below" ? on < seam.at : on > seam.at).toBe(whole);
      // The piece of the request this place belongs to.
      const leg = place < request.legs[0]!.to! ? request.legs[0]! : request.legs[1]!;
      expect(picture.w > leg.at).toBe(!whole && picture.w > leg.at);
      expect(leg.at > 900_000).toBe(whole);
    }
    expect(Math.min(level, upright)).toBeGreaterThan(50);
  });

  it("a section without an axis has no seam and is asked as ever", () => {
    const cut: DrawingCut = { along: right, legs: [{ at: 40 }] };
    expect(seamOf("top", cut)).toBeNull();
    expect(sectionRequest("top", cut)).toEqual({ view: expect.anything(), along: { x: 1, y: 0, z: 0 }, legs: [{ at: -40 }] });
    expect(followCut(cut, basisOf("top"), [])).toEqual({ cut, states: ["ok"] });
  });
});

describe("whether the other view needs a cutting line", () => {
  const section = { minU: 0, minV: 0, maxU: 200, maxV: 30 }, alone = (cut: DrawingCut, box = section) => standsAlone(cut, seamOf("top", cut)!, BOX, box);

  it("not when line and axis run through the middle, whichever half is cut", () => {
    for (const keep of ["before", "after"] as const) expect(alone(halfCut(keep, 100, { legs: [{ at: 50 }] }))).toBe(true);
    expect(alone(halfCut("before", 100.0004, { legs: [{ at: 50.0009 }] }))).toBe(true);
  });

  it("but when the line or the axis lies beside it, or the section is longer on one side", () => {
    expect(alone(halfCut("before", 100, { legs: [{ at: 50.01 }] }))).toBe(false);
    expect(alone(halfCut("before", 99.9, { legs: [{ at: 50 }] }))).toBe(false);
    expect(alone(halfCut("before", 100, { legs: [{ at: 50 }] }), { ...section, maxU: 190 })).toBe(false);
  });
});

describe("the axis follows the part", () => {
  const hole = (x: number, y: number): DrawingShape => ({ kind: "circle", center: { x, y, z: 19 }, axis: { x: 0, y: 0, z: 1 }, radius: 4 });
  const top = basisOf("top");

  it("with the hole it hangs on, along the line; the piece of the line is answered first", () => {
    const cut: DrawingCut = { along: right, legs: [{ at: 40, hold: hold(0, 0) }], half: { at: 100, keep: "before", hold: hold(0, 0) } };
    expect(followCut(cut, top, [ok(hole(1, 55)), ok(hole(120, 7))])).toEqual({ cut: { ...cut, legs: [{ ...cut.legs[0]!, at: 55 }], half: { ...cut.half!, at: 120 } }, states: ["ok", "ok"] });
    const free: DrawingCut = { ...cut, legs: [{ at: 40 }] };
    expect(followCut(free, top, [ok(hole(120, 7))]).cut.half!.at).toBe(120);
    const upright: DrawingCut = { along: up, legs: [{ at: 0 }], half: { at: 3, keep: "after", hold: hold(0, 2) } };
    expect(followCut(upright, top, [ok(hole(120, 7))]).cut.half!.at).toBe(9);
  });

  it("stays where it was when the hole is gone, not built or not answered yet, and says so", () => {
    const cut = halfCut("before", 100, { half: { at: 100, keep: "before", hold: hold(0, 0) } });
    const alongX: DrawingShape = { kind: "cylinder", at: { x: 5, y: 5, z: 5 }, axis: { x: 1, y: 0, z: 0 }, radius: 3 };
    for (const [answer, state] of [[{ state: "lost" }, "lost"], [{ state: "split", pieces: ["a", "b"] }, "lost"], [ok(alongX), "lost"], [{ state: "notBuilt" }, "unknown"], [undefined, "pending"]] as [DrawingAnchorResult | undefined, string][]) {
      expect(followCut(cut, top, [answer])).toEqual({ cut, states: ["ok", state] });
    }
  });

  it("a click on something round gives the axis, on anything else none", () => {
    const across: DrawingShape = { kind: "cylinder", at: { x: 30, y: 9, z: 0 }, axis: { x: 0, y: 1, z: 0 }, radius: 3 };
    expect(axisOn(top, { along: right }, hole(30, 9), edge)).toEqual({ at: 30, hold: hold(0, 0) });
    expect(axisOn(top, { along: up }, hole(30, 9), edge)!.at).toBe(9);
    expect(axisOn(top, { along: right }, across, edge)!.at).toBe(30);
    // The axis runs along the line: it says no place on it.
    expect(axisOn(top, { along: up }, across, edge)).toBeNull();
    for (const shape of [{ kind: "point", at: { x: 1, y: 2, z: 3 } }, { kind: "plane", at: { x: 1, y: 2, z: 3 }, normal: { x: 1, y: 0, z: 0 } }, { kind: "other" }] as DrawingShape[]) expect(axisOn(top, { along: right }, shape, edge)).toBeNull();
    // What is stored gives the same place again.
    const found = axisOn(top, { along: right }, hole(30, 9), edge)!;
    expect(followCut(halfCut("before", 0, { half: { at: 0, keep: "before", hold: found.hold } }), top, [ok(hole(30, 9))]).cut.half!.at).toBe(30);
  });

  it("without a click it is the middle of the outline, and a warning when the part no longer reaches it", () => {
    expect([middleAxis({ along: right }, BOX), middleAxis({ along: { u: 0, v: -1 } }, BOX)]).toEqual([100, -50]);
    expect([0, 100, 200].map((at) => seamIssue(halfCut("before", at), BOX))).toEqual(["everything", null, "nothing"]);
    expect([-5, 100, 205].map((at) => seamIssue(halfCut("after", at), BOX))).toEqual(["nothing", null, "everything"]);
    expect(seamIssue({ along: right, legs: [{ at: 1 }] }, BOX)).toBeNull();
  });
});

describe("on the sheet", () => {
  it("the cutting line ends at the axis, on both sides and in both directions", () => {
    const ends = (cut: DrawingCut, box = BOX) => cutPoints(cut, box, 1).map((p) => [p.u, p.v]);
    expect(ends(halfCut("before"))).toEqual([[100, 40], [202, 40]]);
    expect(ends(halfCut("after"))).toEqual([[-2, 40], [100, 40]]);
    expect(ends({ along: up, legs: [{ at: -30 }], half: { at: 50, keep: "before" } })).toEqual([[30, 50], [30, 102]]);
    expect(ends({ along: up, legs: [{ at: -30 }], half: { at: 50, keep: "after" } })).toEqual([[30, -2], [30, 50]]);
    // An end the user drew counts on the side that is cut only.
    expect(ends(halfCut("before", 100, { start: 10, end: 150 }))).toEqual([[100, 40], [150, 40]]);
    // The part became too short: the line still runs the right way.
    expect(ends(halfCut("before", 300))).toEqual([[300, 40], [302, 40]]);
    expect(ends(halfCut("after", -50))).toEqual([[-52, 40], [-50, 40]]);
    expect(cutLine(owner, paperView(BOX, 0, 0, 1), BOX, halfCut("before", 300), "A", measure).points).toHaveLength(2);
  });

  it("a thin chain line parts the halves, upright or level, a little longer than the picture", () => {
    const paper = paperView(BOX, 50, 60, 0.5);
    const [mark] = seamStrokes(owner, { axis: "x", at: 100, uncut: "below" }, paper);
    expect(mark).toMatchObject({ width: 0.25, owner, curves: [{ kind: "line", start: { x: 100, y: 58 }, end: { x: 100, y: 112 } }] });
    expect(mark!.dash).toHaveLength(4);
    expect(seamStrokes(owner, { axis: "y", at: 20, uncut: "below" }, paper)[0]).toMatchObject({ curves: [{ start: { x: 48, y: 100 }, end: { x: 152, y: 100 } }] });
  });

  it("no half shows what is hidden", () => {
    const lines = cornerSection(), mixed = { ...lines, lines: lines.lines.map((l, i) => (i % 3 ? l : { ...l, visible: false })) };
    const seen = seenOnly(mixed);
    expect(seen.lines.length).toBe(mixed.lines.filter((l) => l.visible).length);
    expect(seen.lines.every((l) => l.visible)).toBe(true);
    expect([seen.areas, seen.box]).toEqual([mixed.areas, mixed.box]);
  });

  it("says when the part is longer on one side of the axis", () => {
    expect([100, 100.0004, 101, 60].map((at) => isUneven({ axis: "x", at, uncut: "below" }, BOX))).toEqual([false, false, true, true]);
    expect([50, 49].map((at) => isUneven({ axis: "y", at, uncut: "above" }, BOX))).toEqual([false, true]);
  });
});
