// The letters at a cutting line and at the circle of a detail keep 1 mm away from every line of the view, or say that they are crowded: random circles and lines, straight,
// slanted and with steps, on the stored models at the scales they are drawn in. The distances are worked out here, not with what the program uses to look for a place.
import { describe, expect, it } from "vitest";
import type { DrawingView } from "../../../app/src/document/types.ts";
import { Taken } from "../../../app/src/drawing/clear.ts";
import type { FlatPoint } from "../../../app/src/drawing/curves.ts";
import { detailCircle } from "../../../app/src/drawing/detail.ts";
import { boxesOverlap, paperView, type PaperView } from "../../../app/src/drawing/dimension.ts";
import { viewStrokes } from "../../../app/src/drawing/lines.ts";
import { lineCurve, stroke } from "../../../app/src/drawing/marks.ts";
import { cutLine, cutThrough } from "../../../app/src/drawing/section.ts";
import type { SceneBox, SceneMark, SceneOwner } from "../../../app/src/drawing/types.ts";
import { DRAWING_MODELS, STORED_VIEWS, drawingAnswers } from "../../fixtures/drawing/drawing-answers.ts";
import { along, random } from "./flat-curves.ts";
import { measure } from "./sheet-helpers.ts";

const owner: SceneOwner = { kind: "view", id: "z1" };
const view: DrawingView = { id: "z1", kind: "top", shown: [], omitted: [], sight: [], hidden: true, smooth: true };

/** The drawn lines as straight pieces. */
const pointsOf = (marks: readonly SceneMark[]): [FlatPoint, FlatPoint][] =>
  marks.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c) => {
    // On the paper y points down, so an arc runs from its end to its start in numbers.
    const p = along(c.kind === "arc" || c.kind === "ellipseArc" ? { ...c, start: c.end, end: c.start } : c, c.kind === "line" ? 1 : 720);
    return p.slice(1).map((q, i): [FlatPoint, FlatPoint] => [p[i]!, q]);
  }) : []));

/** The distance between a box and a piece of a line, by halving: the distance from a box is convex along a line. */
function gap(b: SceneBox, [p, q]: readonly [FlatPoint, FlatPoint]): number {
  const at = (t: number) => {
    const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t;
    return Math.hypot(Math.max(b.x - x, 0, x - b.x - b.width), Math.max(b.y - y, 0, y - b.y - b.height));
  };
  let [low, high] = [0, 1];
  for (let i = 0; i < 40; i++) {
    const [a, c] = [low + (high - low) / 3, high - (high - low) / 3];
    if (at(a) <= at(c)) high = c;
    else low = a;
  }
  return Math.min(at(0), at(1), at((low + high) / 2));
}
const nearest = (b: SceneBox, lines: readonly (readonly [FlatPoint, FlatPoint])[]): number =>
  Math.min(Infinity, ...lines.filter(([p, q]) => boxesOverlap({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(q.x - p.x), height: Math.abs(q.y - p.y) }, b, 2)).map((l) => gap(b, l)));

function eachView(run: (place: { name: string; box: NonNullable<ReturnType<ReturnType<typeof drawingAnswers>["view"]>["box"]>; paper: PaperView; marks: SceneMark[]; lines: [FlatPoint, FlatPoint][]; next: () => number }) => void): void {
  for (const model of DRAWING_MODELS) for (const kind of STORED_VIEWS) for (const size of [60, 160]) {
    const answer = drawingAnswers(model).view(kind), box = answer.box!;
    const paper = paperView(box, 100, 100, size / Math.max(box.maxU - box.minU, box.maxV - box.minV));
    const marks = viewStrokes(view, answer, paper, []);
    run({ name: `${model} ${kind} ${size}`, box, paper, marks, lines: pointsOf(marks), next: random(model.length * 1000 + kind.length * 10 + size) });
  }
}

describe("letters keep clear of the edges", () => {
  it("at the circle of a detail, wherever it is and however large", () => {
    let free = 0, crowded = 0, moved = 0;
    eachView(({ name, box, paper, marks, lines, next }) => {
      const taken = new Taken(measure, marks);
      for (let i = 0; i < 40; i++) {
        const circle = { u: box.minU + next() * (box.maxU - box.minU), v: box.minV + next() * (box.maxV - box.minV), radius: (3 + next() * 17) / paper.factor };
        const drawn = detailCircle(owner, paper, circle, "Z", measure, { taken }), c = paper.at(circle.u, circle.v);
        const round = pointsOf([stroke(owner, [{ kind: "circle", center: c, radius: circle.radius * paper.factor }])]);
        expect({ name, circle, off: nearest(drawn.letterBox, round) > 1 }).toEqual({ name, circle, off: true });
        const clear = nearest(drawn.letterBox, lines) >= 1;
        expect({ name, circle, right: clear || drawn.crowded }).toEqual({ name, circle, right: true });
        if (drawn.crowded) crowded++;
        else free++;
        if (JSON.stringify(drawn.letterBox) !== JSON.stringify(detailCircle(owner, paper, circle, "Z", measure).letterBox)) moved++;
      }
    });
    // Crowded is the exception, and many a letter did have to move.
    expect([crowded / (free + crowded) < 0.1, moved > 100]).toEqual([true, true]);
  });

  it("at a cutting line, straight, slanted and with steps, also from the line itself and from each other", () => {
    let free = 0, crowded = 0, steps = 0;
    eachView(({ name, box, paper, marks, lines, next }) => {
      const taken = new Taken(measure, marks);
      for (let i = 0; i < 80; i++) {
        const point = () => ({ u: box.minU + (next() * 1.2 - 0.1) * (box.maxU - box.minU), v: box.minV + (next() * 1.2 - 0.1) * (box.maxV - box.minV) });
        const cut = { ...cutThrough(Array.from({ length: 2 + (i % 7) }, point), box)!, ...(i % 3 ? {} : { flip: true as const }) };
        if (cut.legs.length > 1) steps++;
        const drawn = cutLine(owner, paper, box, cut, i % 5 ? "A" : "AB", measure, { taken });
        const own = pointsOf([stroke(owner, drawn.points.slice(1).map((q, k) => lineCurve(drawn.points[k]!.x, drawn.points[k]!.y, q.x, q.y)))]);
        const [a, b] = drawn.letterBoxes as [SceneBox, SceneBox];
        const clear = Math.min(nearest(a, lines), nearest(b, lines), nearest(a, own), nearest(b, own)) >= 1 && !boxesOverlap(a, b, 0);
        expect({ name, cut, right: clear || drawn.crowded }).toEqual({ name, cut, right: true });
        if (drawn.crowded) crowded++;
        else free++;
      }
    });
    expect([crowded / (free + crowded) < 0.1, steps > 100]).toEqual([true, true]);
  });

  it("where there is no room it says so, and still picks a place no line runs through if there is one", () => {
    const paper = paperView({ minU: 0, minV: 0, maxU: 100, maxV: 100 }, 0, 0, 1), circle = { u: 50, v: 50, radius: 10 };
    const bars = (step: number) => stroke(owner, Array.from({ length: Math.floor(100 / step) }, (_, i) => lineCurve(0, i * step, 100, i * step)));
    const tight = detailCircle(owner, paper, circle, "Z", measure, { taken: new Taken(measure, [bars(6)]) });
    expect(tight.crowded).toBe(true);
    expect(nearest(tight.letterBox, pointsOf([bars(6)]))).toBeGreaterThan(0);
    const none = detailCircle(owner, paper, circle, "Z", measure, { taken: new Taken(measure, [bars(2)]) });
    expect([none.crowded, none.letterBox]).toEqual([true, detailCircle(owner, paper, circle, "Z", measure).letterBox]);
    expect(cutLine(owner, paper, { minU: 0, minV: 0, maxU: 100, maxV: 100 }, { along: { u: 1, v: 0 }, legs: [{ at: 50 }], start: 30, end: 70 }, "A", measure, { taken: new Taken(measure, [bars(2)]) }).crowded).toBe(true);
  });
});
