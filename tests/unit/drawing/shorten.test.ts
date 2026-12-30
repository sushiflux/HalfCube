// A shortened view: the middle falls away between two break lines, the ends stay as they are and move together, and every dimension keeps its true length.
import { describe, expect, it } from "vitest";
import type { DrawingShorten } from "../../../app/src/document/types.ts";
import type { FlatPoint } from "../../../app/src/drawing/curves.ts";
import { drawLinear } from "../../../app/src/drawing/dimension.ts";
import { BREAK_GAP, breakIssue, breakLines, breakOf, isLeftOut, piecesOf, shortenCurve, shortenLines, shortenedAt, shortenedBox, shortenedPapers, stretchesOf, suggestShorten, type Break } from "../../../app/src/drawing/shorten.ts";
import type { SceneOwner } from "../../../app/src/drawing/types.ts";
import { measureDimension } from "../../../app/src/drawing/viewspace.ts";
import { DRAWING_MODELS, STORED_VIEWS, drawingAnswers } from "../../fixtures/drawing/drawing-answers.ts";
import { KINDS, along, endsOf, random, randomCurve } from "./flat-curves.ts";

const owner: SceneOwner = { kind: "view", id: "z1" };
const BOX = { minU: -100, minV: -20, maxU: 1900, maxV: 60 };
const level = (low: number, high: number): DrawingShorten => ({ axis: "horizontal", low, high });

describe("where it breaks", () => {
  it("both ends keep their length when the part grows, and the gap is the same on every scale", () => {
    const b = breakOf(level(150, 100), BOX, 0.2)!;
    expect(b).toEqual({ axis: "x", low: 50, high: 1800, move: 1750 - BREAK_GAP / 0.2 });
    expect(shortenedBox(b, BOX)).toEqual({ ...BOX, maxU: 1900 - b.move });
    expect((shortenedAt(b, 1800) - shortenedAt(b, 50)) * 0.2).toBeCloseTo(BREAK_GAP, 9);
    expect(breakOf(level(150, 100), { ...BOX, maxU: 2900 }, 0.2)).toMatchObject({ low: 50, high: 2800 });
    expect(breakOf({ axis: "vertical", low: 10, high: 10 }, BOX, 1)).toEqual({ axis: "y", low: -10, high: 50, move: 57 });
  });

  it("a part so short that nothing would fall away, or less than the gap takes, is shown whole", () => {
    expect(breakOf(level(1000, 1000), BOX, 1)).toBeNull();
    expect(breakOf(level(5000, 100), BOX, 1)).toBeNull();
    expect(breakOf(level(1000, 998), BOX, 1)).toBeNull();
    expect(breakOf(level(1000, 990), BOX, 1)).toMatchObject({ move: 7 });
  });

  it("a place in the part left out goes to the nearer break line", () => {
    const b: Break = { axis: "x", low: 100, high: 900, move: 780 };
    expect([0, 100, 101, 499, 501, 899, 900, 1000].map((n) => shortenedAt(b, n))).toEqual([0, 100, 100, 100, 120, 120, 120, 220]);
  });
});

describe("the lines", () => {
  /** Where a place of the shortened picture lies on the part. */
  const back = (b: Break, p: FlatPoint): FlatPoint => (p[b.axis] >= b.high - b.move - 1e-9 ? { ...p, [b.axis]: p[b.axis] + b.move } : p);

  it.each(KINDS)("%s: both ends of the view stay, cut exactly at the break lines", (kind) => {
    const next = random(kind.length * 31 + 7);
    let cut = 0;
    for (let i = 0; i < 100; i++) {
      const curve = randomCurve(kind, next), low = next() * 60 - 50, high = low + 5 + next() * 60;
      const b: Break = { axis: next() < 0.5 ? "x" : "y", low, high, move: high - low - 3 };
      const pieces = shortenCurve(curve, b), old = endsOf(curve);
      for (const piece of pieces) {
        for (const p of along(piece, 60)) expect(p[b.axis] <= low + 1e-6 || p[b.axis] >= high - b.move - 1e-6).toBe(true);
        for (const p of endsOf(piece)) {
          const q = back(b, p), own = old.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 1e-9);
          // Halves of a round line that is nearly whole meet away from the break.
          const joint = pieces.some((other) => other !== piece && endsOf(other).some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 1e-9));
          if (own || joint) continue;
          cut++;
          expect(Math.min(Math.abs(p[b.axis] - low), Math.abs(p[b.axis] - (high - b.move)))).toBeLessThan(1e-6);
        }
      }
      // Everything of the curve outside the part left out is still there.
      const shown = pieces.flatMap((c) => along(c, 800)).map((p) => back(b, p));
      const lost = along(curve, 60).filter((p) => (p[b.axis] < low - 1e-3 || p[b.axis] > high + 1e-3) && !shown.some((s) => Math.hypot(s.x - p.x, s.y - p.y) < 4));
      expect({ curve, b, lost }).toEqual({ curve, b, lost: [] });
    }
    expect(cut).toBeGreaterThan(40);
  });

  it("of real views: nothing between the break lines, nothing beside the outline, every line under its own name", () => {
    for (const model of DRAWING_MODELS) for (const kind of STORED_VIEWS.slice(0, 3)) {
      const lines = drawingAnswers(model).view(kind), box = lines.box!, width = box.maxU - box.minU;
      const b = breakOf(level(width * 0.3, width * 0.2), box, 1)!, short = shortenLines(lines, box, b);
      expect(short.box!.maxU - short.box!.minU).toBeCloseTo(width / 2 + BREAK_GAP, 9);
      expect(short.trust).toBe("exact");
      for (const { curve, name } of short.lines) {
        expect(lines.lines.some((l) => l.name === name)).toBe(true);
        for (const p of along(curve, 10)) {
          expect([p.x <= b.low + 1e-6 || p.x >= b.high - b.move - 1e-6, p.x >= box.minU - 1e-4, p.x <= short.box!.maxU + 1e-4, p.y >= box.minV - 1e-4, p.y <= box.maxV + 1e-4]).toEqual([true, true, true, true, true]);
        }
      }
    }
  });
});

describe("on the sheet", () => {
  it("says which place of the part is drawn where, so that something can be measured there", () => {
    for (const axis of ["horizontal", "vertical"] as const) {
      const box = axis === "horizontal" ? BOX : { minU: -20, minV: -100, maxU: 60, maxV: 1900 };
      const { model } = shortenedPapers(breakOf({ axis, low: 400, high: 300, keep: [{ from: 700, to: 900 }] }, box, 0.1)!, box, 40, 60, 0.1);
      for (const along of [-100, 250, 300, 700, 820, 900, 1600, 1900]) {
        const [u, v] = axis === "horizontal" ? [along, 10] : [10, along], { x, y } = model.at(u, v);
        expect(model.from({ x, y })).toEqual({ u: expect.closeTo(u, 6), v: expect.closeTo(v, 6) });
      }
    }
  });

  it("the length over the break is the true one, its line ends at the ends of the shortened picture", () => {
    const { lines, answers } = { lines: drawingAnswers("worktop").view("front"), answers: drawingAnswers("worktop") };
    const box = lines.box!, b = breakOf(level(400, 300), box, 0.1)!, papers = shortenedPapers(b, box, 40, 60, 0.1);
    const low = answers.anchor({ kind: "extent", axis: "x", end: "low" });
    if (low.state !== "ok") throw new Error("the length of the worktop");
    const of = (at?: number) => {
      const end = { kind: "extent" as const, axis: "x" as const, end: "high" as const }, vertex = { kind: "vertex" as const, at: { body: "b1" }, vertex: "v" };
      const measured = measureDimension({ kind: "distance", axis: "horizontal", a: { ...end, end: "low" }, b: at === undefined ? end : vertex }, "front", low.shape, at === undefined ? low.shape : { kind: "point", at: { x: at, y: 0, z: 0 } })!;
      if (measured.geometry.kind !== "linear") throw new Error("a distance");
      const drawn = drawLinear(papers.model, measured.geometry, { kind: "row", side: "below", row: 0 }, undefined, "", 8);
      return { value: measured.value, ends: drawn.arrows.map((a) => a.tip.x) };
    };
    expect(of()).toEqual({ value: 2460, ends: [40, expect.closeTo(40 + 70 + BREAK_GAP, 9)] });
    // To an edge in the part left out: its true distance, and the line ends at the nearer break line.
    const middle = of(box.minU + 900);
    expect(middle).toEqual({ value: expect.closeTo(900, 9), ends: [40, expect.closeTo(80, 9)] });
    expect(of(box.minU + 1900).ends[1]).toBeCloseTo(80 + BREAK_GAP, 9);
    expect(papers.model.width).toBeCloseTo(73, 9);
  });

  it.each(["horizontal", "vertical"] as const)("two break lines across the view, %s, with the zigzag where no line of the view ends", (axis) => {
    const box = { minU: 0, minV: 0, maxU: 300, maxV: 300 }, flat = axis === "horizontal";
    // Six long edges, one of them in the very middle.
    const edges = [0, 60, 130, 150, 170, 300].map((n) => ({ class: "sharp" as const, visible: true, entry: 0, name: `e${n}`, curve: { kind: "line" as const, start: flat ? { x: 0, y: n } : { x: n, y: 0 }, end: flat ? { x: 300, y: n } : { x: n, y: 300 } } }));
    const view = { trust: "exact" as const, doubts: [], leftOut: [], box, lines: edges };
    const b = breakOf({ axis, low: 50, high: 80 }, box, 0.5)!, short = shortenLines(view, box, b), { lines: paper } = shortenedPapers(b, box, 10, 20, 0.5);
    const marks = breakLines(owner, b, short, paper);
    const points = marks.map((m) => (m.kind === "stroke" ? m.curves.flatMap((c) => (c.kind === "line" ? [c.start, c.end] : [])) : []));
    const across = (p: FlatPoint) => (flat ? p.x : p.y), run = (p: FlatPoint) => (flat ? p.y : p.x);
    const at = points.map((own) => across(own[0]!));
    expect(Math.abs(at[1]! - at[0]!)).toBeCloseTo(BREAK_GAP, 9);
    for (const own of points) {
      // A little longer than the view, and straight wherever an edge of the part ends at it.
      expect([Math.min(...own.map(run)), Math.max(...own.map(run))]).toEqual([(flat ? 20 : 10) - 1, (flat ? 20 : 10) + 151]);
      const zigzag = own.filter((p) => Math.abs(across(p) - across(own[0]!)) > 0.1).map(run), offset = flat ? (n: number) => 170 - n / 2 : (n: number) => 10 + n / 2;
      for (const n of [0, 60, 130, 150, 170, 300]) for (const z of zigzag) expect(Math.abs(offset(n) - z)).toBeGreaterThan(1);
      expect(own.length).toBe(10);
    }
  });
});

describe("several breaks", () => {
  /** Ends of 200 mm, and two pieces of 100 mm in between: three gaps. */
  const three = (low = 200, high = 200): DrawingShorten => ({ axis: "horizontal", low, high, keep: [{ from: 500, to: 600 }, { from: 1000, to: 1100 }] });
  const b = breakOf(three(), BOX, 0.5)!;

  it("each gap takes the same room, and every piece moves by what is left out before it", () => {
    expect(b).toEqual({ axis: "x", low: 100, high: 1700, move: 1382, between: [{ low: 500, high: 600, move: 394 }, { low: 1000, high: 1100, move: 788 }] });
    expect(shortenedBox(b, BOX)).toEqual({ ...BOX, maxU: 518 });
    expect(piecesOf(b).map((p) => [p.low - p.move, p.high - p.move])).toEqual([[-Infinity, 100], [106, 206], [212, 312], [318, Infinity]]);
    expect(stretchesOf(b)).toEqual([{ axis: "x", low: -Infinity, high: 100, move: 0 }, { axis: "x", low: 500, high: 600, move: -394 }, { axis: "x", low: 1000, high: 1100, move: -788 }, { axis: "x", low: 1700, high: Infinity, move: -1382 }]);
    expect([0, 100, 101, 299, 301, 499, 500, 550, 600, 700, 900, 1050, 1300, 1500, 1700, 1900].map((n) => shortenedAt(b, n))).toEqual([0, 100, 100, 100, 106, 106, 106, 156, 206, 206, 212, 262, 312, 318, 318, 518]);
    expect([0, 100, 101, 499, 500, 600, 601, 1050, 1699, 1700].map((n) => isLeftOut(b, n))).toEqual([false, false, true, true, false, false, true, false, true, false]);
  });

  it("upright as well, and one break without pieces is what it always was", () => {
    const tall = { minU: 0, minV: 0, maxU: 40, maxV: 1000 };
    expect(breakOf({ axis: "vertical", low: 100, high: 100, keep: [{ from: 400, to: 500 }] }, tall, 1)).toEqual({ axis: "y", low: 100, high: 900, move: 694, between: [{ low: 400, high: 500, move: 297 }] });
    const one = breakOf(level(150, 100), BOX, 0.2)!;
    expect("between" in one).toBe(false);
    expect(stretchesOf(one)).toEqual([{ axis: "x", low: -Infinity, high: 50, move: 0 }, { axis: "x", low: 1800, high: Infinity, move: -one.move }]);
  });

  it("what is shorter than the gap itself is shown, not left out", () => {
    // Between the low end and the first piece there are 4 mm, and the gap would take 6.
    const near = breakOf({ ...three(596) }, BOX, 0.5)!;
    expect(near).toEqual({ axis: "x", low: 600, high: 1700, move: 988, between: [{ low: 1000, high: 1100, move: 394 }] });
    // The same before the high end; and with nothing left out anywhere the view is whole.
    expect(breakOf(three(200, 796), BOX, 0.5)).toMatchObject({ low: 100, high: 1000, between: [{ low: 500, high: 600 }] });
    const all = { axis: "horizontal" as const, low: 596, high: 1296, keep: [{ from: 500, to: 600 }] };
    expect([breakOf(all, BOX, 0.5), breakIssue(all, BOX, 0.5)]).toEqual([null, "nothing"]);
  });

  it("a part that changed so that pieces lie over each other is shown whole, and it says why", () => {
    expect([breakOf(three(), BOX, 0.5) !== null, breakIssue(three(), BOX, 0.5)]).toEqual([true, null]);
    // Grown to the low side, shorter at the high end, and gone altogether.
    const cases = [[{ ...BOX, minU: 350 }, "overlap"], [{ ...BOX, maxU: 1250 }, "overlap"], [{ ...BOX, minU: 0, maxU: 400 }, "nothing"]] as const;
    for (const [box, issue] of cases) expect([breakOf(three(), box, 0.5), breakIssue(three(), box, 0.5)]).toEqual([null, issue]);
    expect(breakIssue(level(1000, 1000), BOX, 1)).toBe("nothing");
    const swapped = { ...three(), keep: three().keep!.toReversed() };
    expect(breakIssue(swapped, BOX, 0.5)).toBe("overlap");
  });

  it.each(KINDS)("%s: every piece stays, cut exactly at its break lines and moved to its place", (kind) => {
    const next = random(kind.length * 17 + 3);
    let cut = 0;
    for (let i = 0; i < 60; i++) {
      const axis = next() < 0.5 ? "horizontal" as const : "vertical" as const, box = { minU: -100, minV: -100, maxU: 100, maxV: 100 };
      const at = [next() * 25 - 60, next() * 10 - 20, next() * 10, next() * 10 + 20] as const, own = breakOf({ axis, low: at[0] + 100, high: 100 - at[3], keep: [{ from: at[1], to: at[2] }] }, box, 1)!;
      const curve = randomCurve(kind, next), pieces = shortenCurve(curve, own), shown = piecesOf(own), a = own.axis;
      if (pieces.length > 1) cut++;
      for (const piece of pieces) for (const p of along(piece, 10)) expect(shown.some((s) => p[a] >= s.low - s.move - 1e-6 && p[a] <= s.high - s.move + 1e-6)).toBe(true);
      const points = pieces.flatMap((c) => along(c, 800));
      const lost = along(curve, 60).filter((p) => shown.some((s) => p[a] > s.low + 1e-3 && p[a] < s.high - 1e-3 && !points.some((q) => Math.hypot(q.x - p.x + (a === "x" ? s.move : 0), q.y - p.y + (a === "y" ? s.move : 0)) < 4)));
      expect({ curve, own, lost }).toEqual({ curve, own, lost: [] });
    }
    expect(cut).toBeGreaterThan(5);
  });

  it("three breaks on the sheet: true lengths, and two lines at each of them", () => {
    const answers = drawingAnswers("worktop"), lines = answers.view("front"), box = lines.box!, from = box.minU;
    const own = breakOf({ axis: "horizontal", low: 300, high: 300, keep: [{ from: from + 800, to: from + 900 }, { from: from + 1500, to: from + 1700 }] }, box, 0.1)!;
    const papers = shortenedPapers(own, box, 40, 60, 0.1), short = shortenLines(lines, box, own);
    expect(papers.model.width).toBeCloseTo(30 + 10 + 20 + 30 + 3 * BREAK_GAP, 9);
    const at = (x: number) => ({ kind: "point" as const, at: { x: from + x, y: 0, z: 0 } }), vertex = { kind: "vertex" as const, at: { body: "b1" }, vertex: "v" };
    const of = (a: number, c: number) => {
      const measured = measureDimension({ kind: "distance", axis: "horizontal", a: vertex, b: vertex }, "front", at(a), at(c))!;
      if (measured.geometry.kind !== "linear") throw new Error("a distance");
      return { value: measured.value, ends: drawLinear(papers.model, measured.geometry, { kind: "row", side: "below", row: 0 }, undefined, "", 8).arrows.map((arrow) => arrow.tip.x) };
    };
    const near = (n: number) => expect.closeTo(n, 9);
    // From end to end, from an end into each piece, from piece to piece, and to a place that is left out.
    expect(of(0, 2460)).toEqual({ value: near(2460), ends: [near(40), near(139)] });
    expect(of(100, 850)).toEqual({ value: near(750), ends: [near(50), near(78)] });
    expect(of(850, 1600)).toEqual({ value: near(750), ends: [near(78), near(96)] });
    expect(of(1600, 2400)).toEqual({ value: near(800), ends: [near(96), near(133)] });
    expect(of(100, 1200)).toEqual({ value: near(1100), ends: [near(50), near(83)] });
    const across = breakLines(owner, own, short, papers.lines).map((m) => (m.kind === "stroke" && m.curves[0]!.kind === "line" ? m.curves[0]!.start.x : NaN));
    expect(across).toEqual([70, 73, 83, 86, 106, 109].map(near));
  });
});

describe("what the button suggests", () => {
  const board = (features: readonly number[], length = 2460) => ({
    trust: "exact" as const,
    doubts: [],
    leftOut: [],
    box: { minU: 0, minV: 0, maxU: length, maxV: 600 },
    lines: [[0, 0, length, 0], [0, 600, length, 600], ...[0, ...features, length].map((x) => [x, 0, x, 600])].map(([x, y, u, v], i) => ({ class: "sharp" as const, visible: true, entry: 0, name: `e${i}`, curve: { kind: "line" as const, start: { x: x!, y: y! }, end: { x: u!, y: v! } } })),
  });

  it("so much that the view fits into the room at the scale of the others", () => {
    for (const room of [60, 90, 180]) for (const features of [[], [30], [2440]]) {
      const lines = board(features), shorten = suggestShorten(lines, lines.box, 0.1, room)!;
      expect([shorten.axis, shorten.low > 0, shorten.high > 0]).toEqual(["horizontal", true, true]);
      const b = breakOf(shorten, lines.box, 0.1)!, width = (shortenedBox(b, lines.box).maxU - lines.box.minU) * 0.1;
      expect(width).toBeLessThanOrEqual(room + 1e-9);
      expect(width).toBeGreaterThan(room - 0.3);
    }
  });

  it("out of a stretch where nothing changes, if there is one that is long enough", () => {
    // 700 mm have to go: there is room for them between 200 and 1040 and not in the middle.
    const lines = board([200, 1040, 1400, 1960]), shorten = suggestShorten(lines, lines.box, 0.1, 179)!, b = breakOf(shorten, lines.box, 0.1)!;
    expect([b.low > 200, b.high < 1040]).toEqual([true, true]);
    expect(suggestShorten(board([]), board([]).box, 0.1, 103)).toEqual(level(500, 500));
  });

  it("never over a hole or from one opening into the next: rather too little, or nothing when the part changes everywhere", () => {
    // 1590 mm would have to go and the longest stretch without a change has 840.
    const lines = board([200, 1040, 1400, 1960]), b = breakOf(suggestShorten(lines, lines.box, 0.1, 90)!, lines.box, 0.1)!;
    expect([b.low, b.high]).toEqual([expect.closeTo(210, 0), expect.closeTo(1030, 0)]);
    const busy = board(Array.from({ length: 24 }, (_, i) => (i + 1) * 100));
    expect(suggestShorten(busy, busy.box, 0.1, 90)).toBeNull();
    // Two openings beside each other in a real worktop stay two.
    const real = drawingAnswers("worktop").view("top"), c = breakOf(suggestShorten(real, real.box!, 0.1, 150)!, real.box!, 0.1)!;
    for (const { curve } of real.lines) for (const p of endsOf(curve)) expect(p.x <= c.low || p.x >= c.high).toBe(true);
  });

  it("nothing where the view fits as it is, or where there is no room at all; an upright part gets shorter upright", () => {
    const lines = board([]);
    expect([suggestShorten(lines, lines.box, 0.1, 246), suggestShorten(lines, lines.box, 0.1, 3)]).toEqual([null, null]);
    expect(suggestShorten(lines, { minU: 0, minV: 0, maxU: 20, maxV: 900 }, 1, 200)).toMatchObject({ axis: "vertical" });
    // Round and curved lines count with their whole reach.
    const real = drawingAnswers("worktop").view("top"), shorten = suggestShorten(real, real.box!, 0.1, 200)!;
    expect(breakOf(shorten, real.box!, 0.1)).not.toBeNull();
  });
});
