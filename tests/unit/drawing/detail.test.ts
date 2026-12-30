// An enlarged detail: its lines are the ones of the view, cut at the circle; its scale, its letter, its circle on the view; and its dimensions are the true sizes.
import { describe, expect, it } from "vitest";
import type { DrawingScale, DrawingView } from "../../../app/src/document/types.ts";
import { Taken } from "../../../app/src/drawing/clear.ts";
import { outsideBy } from "../../../app/src/drawing/clip.ts";
import type { ViewLines } from "../../../app/src/drawing/curves.ts";
import { detailCircle, detailLabel, detailLines, detailPaper, detailRegion, detailScale, inDetail, nextLetter } from "../../../app/src/drawing/detail.ts";
import { boxesOverlap, drawLinear, paperView } from "../../../app/src/drawing/dimension.ts";
import type { SceneOwner } from "../../../app/src/drawing/types.ts";
import { measureDimension } from "../../../app/src/drawing/viewspace.ts";
import { DRAWING_MODELS, STORED_VIEWS, drawingAnswers } from "../../fixtures/drawing/drawing-answers.ts";
import { along, endsOf, random } from "./flat-curves.ts";
import { cornerSection } from "./section-answers.ts";
import { measure, words } from "./sheet-helpers.ts";

const owner: SceneOwner = { kind: "view", id: "z1" };
const text = (s: DrawingScale) => `${s.paper}:${s.model}`;

it("the scale is the next usual one from twice that of the view", () => {
  const of = (paper: number, model: number) => text(detailScale({ paper, model }));
  expect([of(1, 1), of(1, 2), of(1, 5), of(1, 10), of(1, 50), of(1, 1000), of(2, 1), of(5, 1), of(10, 1), of(3, 7), of(1000, 1)]).toEqual(["2:1", "1:1", "1:2", "1:5", "1:20", "1:500", "5:1", "10:1", "20:1", "1:1", "100:1"]);
  expect(detailLabel(words, "Z", { paper: 2, model: 1 })).toBe("Einzelheit Z, 2 : 1");
});

it("letters: sections from A, details from Z back, none twice and none that reads as a number", () => {
  const used = (...letters: string[]): Pick<DrawingView, "letter">[] => [{}, ...letters.map((letter) => ({ letter }))];
  expect([nextLetter("section", used()), nextLetter("section", used("A", "B")), nextLetter("section", used("B")), nextLetter("detail", used("A")), nextLetter("detail", used("Z", "Y"))]).toEqual(["A", "C", "A", "Z", "X"]);
  const taken: string[] = [];
  for (let i = 0; i < 600; i++) taken.push(nextLetter(i % 2 ? "detail" : "section", used(...taken))!);
  expect([new Set(taken).size, taken.every((l) => /^[A-HJ-NP-Z]{1,2}$/.test(l))]).toEqual([600, true]);
  expect(nextLetter("section", "ABCDEFGHJKLMNPQRSTUVWXYZ".split("").flatMap((a) => [a, ..."ABCDEFGHJKLMNPQRSTUVWXYZ".split("").map((b) => a + b)]).map((letter) => ({ letter })))).toBeNull();
});

describe("the lines", () => {
  it("of real views, cut at circles anywhere: every end lies on the circle or was one, and everything else is unchanged", () => {
    const next = random(21);
    let cut = 0;
    for (const model of DRAWING_MODELS) for (const kind of STORED_VIEWS) {
      const lines = drawingAnswers(model).view(kind), box = lines.box!;
      const old = new Set(lines.lines.flatMap((l) => endsOf(l.curve)));
      for (let i = 0; i < 6; i++) {
        const circle = { u: box.minU + next() * (box.maxU - box.minU), v: box.minV + next() * (box.maxV - box.minV), radius: 2 + next() * 60 };
        const region = detailRegion(circle), detail = detailLines(lines, circle);
        expect([detail.trust, detail.box]).toEqual([lines.trust, { minU: circle.u - circle.radius, minV: circle.v - circle.radius, maxU: circle.u + circle.radius, maxV: circle.v + circle.radius }]);
        for (const line of detail.lines) {
          const from = lines.lines.filter((l) => l.name === line.name && l.entry === line.entry && l.class === line.class && l.visible === line.visible);
          expect(from.length).toBeGreaterThan(0);
          const ends = endsOf(line.curve).filter((p) => !old.has(p));
          if (ends.length) cut++;
          for (const p of ends) expect(Math.abs(outsideBy(region, p))).toBeLessThan(1e-6);
          for (const p of along(line.curve, 20)) expect(outsideBy(region, p)).toBeLessThan(1e-6);
        }
        const inside = lines.lines.filter((l) => along(l.curve, 40).some((p) => outsideBy(region, p) < -1e-3)).map((l) => `${l.entry} ${l.name}`);
        const shown = new Set(detail.lines.map((l) => `${l.entry} ${l.name}`));
        expect(inside.filter((k) => !shown.has(k))).toEqual([]);
      }
    }
    expect(cut).toBeGreaterThan(100);
  });

  it("what the view cannot vouch for, its detail cannot either; a curve nobody can read is told", () => {
    const section: ViewLines = cornerSection();
    const broken: ViewLines = { ...section, lines: [...section.lines, { class: "outline", visible: true, entry: 1, name: "x", curve: { kind: "spline", degree: 3, periodic: false, poles: [{ x: 0, y: 0 }, { x: 99, y: 9 }], weights: [1, 1], knots: [0, 1], multiplicities: [4, 4] } }] };
    const detail = detailLines(broken, { u: 23, v: 9.5, radius: 22 });
    expect([detail.trust, detail.doubts]).toEqual(["doubtful", [{ reason: "lineLost", count: 1, entries: [1] }]]);
    const doubts = [{ reason: "timeLimit" as const, count: 1, entries: [] }];
    expect(detailLines({ ...section, trust: "none", doubts, lines: [] }, { u: 0, v: 0, radius: 1 })).toMatchObject({ trust: "none", doubts, lines: [] });
  });
});

describe("on the sheet", () => {
  const circle = { u: 23, v: 9.5, radius: 22 };

  it("dimensions show the true size, drawn as long as the enlarged picture is", () => {
    const paper = detailPaper(circle, 300, 50, { paper: 2, model: 1 });
    expect([paper.width, paper.height]).toEqual([88, 88]);
    // The depth of the hole in the panel, seen from the front: 12 mm of the part, 24 mm on the paper.
    const anchor = { kind: "vertex" as const, at: { body: "b1" }, vertex: "v" }, at = (x: number) => ({ kind: "point" as const, at: { x, y: -3, z: 5.5 } });
    const measured = measureDimension({ kind: "distance", axis: "horizontal", a: anchor, b: anchor }, "front", at(7), at(19))!;
    expect(measured.value).toBe(12);
    if (measured.geometry.kind !== "linear") throw new Error("a distance");
    const drawn = drawLinear(paper, measured.geometry, { kind: "row", side: "below", row: 0 }, undefined, "12", 4);
    const [p, q] = drawn.arrows.map((a) => a.tip) as [{ x: number; y: number }, { x: number; y: number }];
    expect(q.x - p.x).toBeCloseTo(24, 9);
    // It begins where the detail shows the end of the hole.
    expect(p.x).toBeCloseTo(300 + (7 - (circle.u - circle.radius)) * 2, 9);
  });

  it("says what lies in it", () => {
    expect([inDetail(circle, 23, 9.5), inDetail(circle, 45, 9.5), inDetail(circle, 45.1, 9.5)]).toEqual([true, true, false]);
  });

  it("the circle on the view with its letter beside it, where nothing else stands", () => {
    const view = paperView({ minU: 0, minV: 0, maxU: 219, maxV: 160 }, 200, 140, 0.5);
    const first = detailCircle(owner, view, circle, "Z", measure);
    expect(first.marks[0]).toMatchObject({ kind: "stroke", curves: [{ kind: "circle", center: { x: 211.5, y: 215.25 }, radius: 11 }] });
    expect(first.marks[1]).toMatchObject({ kind: "text", text: "Z", height: 5, bold: true });
    const { letterBox: a } = first;
    // Above on the left, off the circle by a millimetre.
    expect(Math.hypot(211.5 - (a.x + a.width), 215.25 - (a.y + a.height))).toBeCloseTo(12.05, 9);
    const second = detailCircle(owner, view, circle, "Z", measure, { taken: new Taken(measure, first.marks.slice(1)) });
    expect(boxesOverlap(second.letterBox, a)).toBe(false);
    const all = detailCircle(owner, view, circle, "Z", measure, { taken: new Taken(measure, [{ kind: "fill", owner, points: [{ x: 0, y: 0 }, { x: 420, y: 0 }, { x: 420, y: 297 }, { x: 0, y: 297 }] }]) });
    expect([first.crowded, second.crowded, all.crowded, all.letterBox]).toEqual([false, false, true, a]);
    for (const { box, letterBox } of [first, second]) expect([box.x <= letterBox.x, box.y <= letterBox.y, box.x + box.width >= letterBox.x + letterBox.width, box.width >= 22]).toEqual([true, true, true, true]);
  });
});
