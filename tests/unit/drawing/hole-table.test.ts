import { describe, expect, it } from "vitest";
import type { DrawingHoleTable } from "../../../app/src/document/types.ts";
import { Taken } from "../../../app/src/drawing/clear.ts";
import { apart, boxesOverlap } from "../../../app/src/drawing/dimension.ts";
import type { Ref } from "../../../app/src/drawing/features.ts";
import {
  confirmHoleTable, holeNumberMarks, holeTableDrawing, holeTableIssue, holeTablePlace, holeTableSize, holeTableWarnings, newHoleTable, readHoleTable, withoutHoleRow, type HoleTableContext,
} from "../../../app/src/drawing/hole-table.ts";
import type { HoleTableAnswers, SceneMark, SceneText } from "../../../app/src/drawing/types.ts";
import { boxCurves, stroke } from "../../../app/src/drawing/marks.ts";
import type { DrawingAnchorResult } from "../../../app/src/engine/generated/protocol.ts";
import { measure, words } from "./sheet-helpers.ts";
import { CORNER, HOLES, PLATE_HOLES, TOP, cornerRef, holeRef, paperOf, sourceOf } from "./hole-plate.ts";

const heads = { number: words.number, holeTable: { number: "Nr.", x: "X", y: "Y", size: "Größe" } };
const source = sourceOf();
const context: HoleTableContext = { basis: TOP, source };
const ok = (ref: Ref): DrawingAnchorResult => ({ state: "ok", shape: ref.shape });

function tableOf(holes: readonly Ref[] = PLATE_HOLES, origin = CORNER, from = source): DrawingHoleTable {
  const found = newHoleTable({ view: "z1", originX: origin, holes, basis: TOP, source: from })!;
  return { id: "z50", ...found.table, place: { x: 25, y: 15 } };
}

const answersFor = (holes: readonly (Ref | DrawingAnchorResult)[] = PLATE_HOLES, origin: Ref | DrawingAnchorResult = CORNER): HoleTableAnswers => ({
  originX: "state" in origin ? origin : ok(origin),
  holes: holes.map((h) => ("state" in h ? h : ok(h))),
});

const texts = (marks: readonly SceneMark[], screenOnly: boolean) => marks.filter((m): m is SceneText => m.kind === "text" && !!m.screenOnly === screenOnly).map((m) => m.text);

describe("a new table of holes", () => {
  it("numbers the holes in the order they were clicked and keeps places and sizes", () => {
    const table = tableOf([PLATE_HOLES[4]!, PLATE_HOLES[0]!]);
    expect(table.holes.map((h) => [h.number, h.was])).toEqual([[1, { x: 36, y: 35 }], [2, { x: 10, y: 10 }]]);
    expect(table.holes[0]!.wasHole).toEqual({ whole: true, through: true, diameter: 18 });
  });

  it("counts to the left and downwards with a minus", () => {
    const table = tableOf([PLATE_HOLES[0]!], cornerRef("v2", 100, 70));
    expect(table.holes[0]!.was).toEqual({ x: -90, y: -60 });
    const reading = readHoleTable(table, context, answersFor([PLATE_HOLES[0]!], cornerRef("v2", 100, 70)));
    expect(texts(holeTableDrawing(table, reading, heads, measure).marks, false)).toContain("-90");
  });

  it("is refused where something cannot be read", () => {
    expect(newHoleTable({ view: "z1", originX: CORNER, holes: [cornerRef("v1", 1, 1)], basis: TOP, source })).toBeNull();
  });
});

describe("reading a table", () => {
  const table = tableOf();
  const read = (answers: HoleTableAnswers | undefined, over = context) => readHoleTable(table, over, answers);

  it("says nothing changed about the part as it was", () => {
    const reading = read(answersFor());
    expect(reading.rows.map((r) => r.state)).toEqual(Array(7).fill("ok"));
    expect(reading.rows[0]).toMatchObject({ number: 1, values: { x: 10, y: 10 }, size: "⌀6,6 durch" });
    expect(holeTableWarnings("z50", reading)).toEqual([]);
  });

  it("marks a moved and a widened hole as changed", () => {
    const moved = [...PLATE_HOLES];
    moved[2] = holeRef("h3", 92, 60, 6.6);
    expect(read(answersFor(moved)).rows.map((r) => r.state)).toEqual(["ok", "ok", "changed", "ok", "ok", "ok", "ok"]);
    const holes = HOLES.map((h, i) => (i === 4 ? ([36, 35, 20] as const) : h));
    const wider = [...PLATE_HOLES];
    wider[4] = holeRef("h5", 36, 35, 20);
    const reading = read(answersFor(wider), { basis: TOP, source: sourceOf(holes) });
    expect(reading.rows[4]).toMatchObject({ state: "changed", size: "⌀20 durch" });
    expect(holeTableWarnings("z50", reading)).toEqual([{ kind: "holeRowChanged", table: "z50", number: 5 }]);
  });

  it("is no change when only the unit or the words are others", () => {
    const inches = { ...source, words: { ...source.words, number: (mm: number) => (mm / 25.4).toFixed(3), through: "through" } };
    expect(read(answersFor(), { basis: TOP, source: inches }).rows.every((r) => r.state === "ok")).toBe(true);
  });

  it("keeps a lost hole with its number and last values", () => {
    const answers = answersFor([...PLATE_HOLES.slice(0, 1), { state: "lost" }, ...PLATE_HOLES.slice(2)]);
    const reading = read(answers);
    expect(reading.rows[1]).toMatchObject({ number: 2, state: "lost", values: { x: 10, y: 60 }, at: { u: 10, v: 60 }, size: "⌀6,6 durch" });
    expect(holeTableWarnings("z50", reading)).toEqual([{ kind: "holeRowLost", table: "z50", number: 2 }]);
    // A hole that is seen from the side now is lost as well.
    const side = [...PLATE_HOLES];
    side[0] = { anchor: PLATE_HOLES[0]!.anchor, shape: { kind: "circle", center: { x: 10, y: 10, z: 8 }, axis: { x: 1, y: 0, z: 0 }, radius: 3.3 } };
    expect(read(answersFor(side)).rows[0]!.state).toBe("lost");
  });

  it("says once that the origin is gone, not built or still to come", () => {
    const gone = read(answersFor(PLATE_HOLES, { state: "lost" }));
    expect(gone.rows.every((r) => r.state === "lost" && r.at === undefined)).toBe(true);
    expect(holeTableWarnings("z50", gone)).toEqual([{ kind: "holeOriginLost", table: "z50" }]);
    const unbuilt = read(answersFor(PLATE_HOLES, { state: "notBuilt" }));
    expect(holeTableWarnings("z50", unbuilt)).toEqual([{ kind: "holeOriginUnknown", table: "z50" }]);
    expect(read(undefined).rows.every((r) => r.state === "pending")).toBe(true);
    expect(read(answersFor(), { basis: "pictorial", source }).rows.every((r) => r.state === "unknown")).toBe(true);
  });
});

describe("drawing a table", () => {
  const table = tableOf();
  const lostSecond = answersFor([PLATE_HOLES[0]!, { state: "lost" }, ...PLATE_HOLES.slice(2)]);

  it("stands as the table of openings does, with heads and a row for each hole", () => {
    const reading = readHoleTable(table, context, answersFor());
    const drawing = holeTableDrawing(table, reading, heads, measure);
    expect(drawing.box).toMatchObject({ x: 25, y: 15, height: 7 + 7 * 6 });
    expect(drawing.box.width).toBe(holeTableSize(reading, heads, measure).width);
    expect(texts(drawing.marks, false).slice(0, 8)).toEqual(["Nr.", "X", "Y", "Größe", "1", "10", "10", "⌀6,6 durch"]);
    expect(drawing.rows.map((r) => r.box.y)).toEqual([22, 28, 34, 40, 46, 52, 58]);
  });

  it("leaves a lost row off the paper without a gap", () => {
    const reading = readHoleTable(table, context, lostSecond);
    const drawing = holeTableDrawing(table, reading, heads, measure);
    expect(texts(drawing.marks, false).filter((t) => /^[1-7]$/.test(t))).toEqual(["1", "3", "4", "5", "6", "7"]);
    expect(texts(drawing.marks, true)).toEqual(["2", "10", "60", "⌀6,6 durch"]);
    // The row that is only on the screen comes after those on paper.
    expect(drawing.rows[1]!.box.y).toBe(15 + 7 + 6 * 6);
    expect(drawing.rows[2]!.box.y).toBe(15 + 7 + 6);
  });

  it("is not on paper at all without one row for it", () => {
    const reading = readHoleTable(table, context, answersFor(PLATE_HOLES, { state: "lost" }));
    expect(holeTableDrawing(table, reading, heads, measure).marks.every((m) => m.screenOnly)).toBe(true);
  });

  it("widens the column of a long size instead of writing it small", () => {
    const reading = readHoleTable(table, context, answersFor());
    const long = { ...reading, rows: reading.rows.map((r) => ({ ...r, size: "M8 – 16 tief, Kernloch 20 tief" })) };
    const drawing = holeTableDrawing(table, long, heads, measure);
    expect(drawing.box.width).toBeGreaterThan(holeTableSize(reading, heads, measure).width);
    const size = drawing.marks.find((m): m is SceneText => m.kind === "text" && m.text.startsWith("M8"))!;
    expect(size.height).toBe(3.5);
  });

  it("writes every text with 1 mm to the sides of its cell", () => {
    const reading = readHoleTable(table, context, answersFor());
    const drawing = holeTableDrawing(table, reading, heads, measure);
    const rules = drawing.marks.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c) => (c.kind === "line" && c.start.x === c.end.x ? [c.start.x] : [])) : []));
    const tight = drawing.marks.filter((m): m is SceneText => m.kind === "text").filter((m) => rules.some((x) => Math.abs(x - m.at.x) < measure(m.text, m.height, false) / 2 + 0.999));
    expect(rules.length).toBeGreaterThan(0);
    expect(tight).toEqual([]);
  });
});

describe("the numbers at the holes", () => {
  const table = tableOf();
  const paper = paperOf();
  const frame = { x: 20, y: 10, width: 390, height: 277 };
  const outline: SceneMark[] = [stroke({ kind: "frame" }, [...boxCurves(paper), ...HOLES.map(([x, y, d]) => ({ kind: "circle" as const, center: paper.at(x, y), radius: d }))])];
  const circlesOf = (marks: readonly SceneMark[]) => marks.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c) => (c.kind === "circle" ? [{ ...c, screenOnly: !!m.screenOnly }] : [])) : []));

  it("puts each number where it touches nothing", () => {
    const reading = readHoleTable(table, context, answersFor());
    const marks = holeNumberMarks(table, reading, paper, { frame, taken: new Taken(measure, outline) }, measure);
    const circles = circlesOf(marks);
    expect(texts(marks, false)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    expect(circles.filter((a, i) => circles.some((b, k) => i < k && Math.hypot(a.center.x - b.center.x, a.center.y - b.center.y) < a.radius + b.radius + 1))).toEqual([]);
    for (const c of circles) {
      const box = { x: c.center.x - c.radius, y: c.center.y - c.radius, width: 2 * c.radius, height: 2 * c.radius };
      expect(boxesOverlap(box, paper, 0)).toBe(true);
      for (const [x, y, d] of HOLES) expect(Math.abs(Math.hypot(c.center.x - paper.at(x, y).x, c.center.y - paper.at(x, y).y) - d)).toBeGreaterThanOrEqual(c.radius + 0.99);
    }
  });

  it("leads no line through another hole", () => {
    const holes = [0, 1, 2, 3].map((i) => holeRef(`r${i}`, 30 + 12 * i, 40, 6)), row = tableOf(holes);
    const reading = readHoleTable(row, context, answersFor(holes));
    const marks = holeNumberMarks(row, reading, paper, { frame, taken: new Taken(measure, outline) }, measure);
    const lines = marks.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c) => (c.kind === "line" ? [[c.start, c.end] as const] : [])) : []));
    expect(lines).toHaveLength(4);
    const through = lines.flatMap((l, i) => reading.rows.filter((r, k) => {
      const centre = paper.at(r.at!.u, r.at!.v);
      return k !== i && apart(l, [centre, centre]) <= r.radius * paper.factor;
    }));
    expect(through).toEqual([]);
  });

  it("shows the number of a lost hole only on the screen and moves no other for it", () => {
    const whole = holeNumberMarks(table, readHoleTable(table, context, answersFor()), paper, { frame, taken: new Taken(measure, outline) }, measure);
    const lost = holeNumberMarks(table, readHoleTable(table, context, answersFor([...PLATE_HOLES.slice(0, 6), { state: "lost" }])), paper, { frame, taken: new Taken(measure, outline) }, measure);
    expect(texts(lost, true)).toEqual(["7"]);
    expect(circlesOf(lost).filter((c) => !c.screenOnly)).toEqual(circlesOf(whole).slice(0, 6));
  });
});

describe("while only the diameters are known", () => {
  const bare = { ...source, facts: undefined }, without: HoleTableContext = { basis: TOP, source: bare };
  const open = (rows: readonly number[]) => rows.map((number) => ({ kind: "holeRowOpen", table: "z50", number }));
  const ALL = [1, 2, 3, 4, 5, 6, 7];
  /** The fifth hole with another diameter. */
  const wider = PLATE_HOLES.map((h, i) => (i === 4 ? holeRef("h5", 36, 35, 20) : h));

  it("a changed one is noticed, and every row says that its size is not complete", () => {
    const same = readHoleTable(tableOf(), without, answersFor());
    expect(same.rows.map((r) => r.state)).toEqual(Array(7).fill("ok"));
    expect(holeTableWarnings("z50", same)).toEqual(open(ALL));
    const now = readHoleTable(tableOf(), without, answersFor(wider));
    expect(now.rows[4]).toMatchObject({ state: "changed", size: "⌀20" });
    expect(holeTableWarnings("z50", now)).toEqual([...open([1, 2, 3, 4]), { kind: "holeRowChanged", table: "z50", number: 5 }, ...open([5, 6, 7])]);
  });

  it("accepting takes the diameter over and nothing else, so the rest is asked about when it is known again", () => {
    const accepted = confirmHoleTable(tableOf(), readHoleTable(tableOf(), without, answersFor(wider)));
    expect(accepted.holes[4]!.wasHole).toEqual({ whole: true, diameter: 20 });
    expect(readHoleTable(accepted, without, answersFor(wider)).rows.map((r) => r.state)).toEqual(Array(7).fill("ok"));
    const again = readHoleTable(accepted, { basis: TOP, source: sourceOf(HOLES.map(([x, y, d], i) => [x, y, i === 4 ? 20 : d])) }, answersFor(wider));
    expect(again.rows.map((r) => r.state)).toEqual(["ok", "ok", "ok", "ok", "changed", "ok", "ok"]);
  });

  it("a new table keeps them, and notices a later change", () => {
    const made = tableOf(PLATE_HOLES, CORNER, bare);
    expect(made.holes[4]!.wasHole).toEqual({ whole: true, diameter: 18 });
    expect(readHoleTable(made, without, answersFor(wider)).rows[4]!.state).toBe("changed");
  });

  it("a row on the counterbore of its hole has not changed", () => {
    const [first] = tableOf().holes, row = { ...first!, wasHole: { whole: true, through: true, diameter: 4, sink: { diameter: 6.6, depth: 2 } } } as const;
    expect(readHoleTable({ ...tableOf(), holes: [row] }, without, answersFor([PLATE_HOLES[0]!])).rows[0]!.state).toBe("ok");
  });
});

describe("a table and what happens to it", () => {
  const table = tableOf();

  it("accepts what changed and leaves the rest", () => {
    const moved = [...PLATE_HOLES];
    moved[2] = holeRef("h3", 92, 60, 6.6);
    const reading = readHoleTable(table, context, answersFor(moved));
    const accepted = confirmHoleTable(table, reading);
    expect(accepted.holes[2]!.was).toEqual({ x: 92, y: 60 });
    expect(accepted.holes.map((h) => h.number)).toEqual(table.holes.map((h) => h.number));
    expect(accepted.holes[0]).toBe(table.holes[0]);
  });

  it("keeps the numbers when a row goes", () => {
    const less = withoutHoleRow(table, 2)!;
    expect(less.holes.map((h) => h.number)).toEqual([1, 3, 4, 5, 6, 7]);
    expect(withoutHoleRow({ ...table, holes: [table.holes[0]!] }, 1)).toBeNull();
  });

  it("takes one table for a view, not beside the table of openings, at most four", () => {
    expect(holeTableIssue({}, "z1", false)).toBeNull();
    expect(holeTableIssue({ holeTables: [table] }, "z1", false)).toBe("there");
    expect(holeTableIssue({}, "z1", true)).toBe("openings");
    expect(holeTableIssue({ holeTables: Array(4).fill(table) }, "z9", false)).toBe("full");
  });

  it("begins at the upper left where there is room", () => {
    const size = holeTableSize(readHoleTable(table, context, answersFor()), heads, measure);
    const frame = { x: 20, y: 10, width: 390, height: 277 };
    expect(holeTablePlace(size, frame, new Taken(measure, []), [])).toEqual({ x: 25, y: 15 });
    const view = { x: 20, y: 10, width: 150, height: 150 };
    const place = holeTablePlace(size, frame, new Taken(measure, []), [view]);
    expect(boxesOverlap({ ...place, ...size }, view, 0)).toBe(false);
    expect(place.y).toBe(15);
  });
});
