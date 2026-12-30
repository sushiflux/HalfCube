// The numbers of the parts on a sheet: where they are set, how a set one is drawn and moved, and on random assemblies that no circle lies on another, leaves the frame,
// covers the title block or comes near an edge, that no line comes near a word, and that every number of the list is on the sheet once or is named. Dimensions only
// decide between sides that are about equally near and keep a line from running along them.
import { describe, expect, it } from "vitest";
import { drawingProblems } from "../../../app/src/document/drawings.ts";
import { DOCUMENT_FORMAT_SURFACES, type DrawingBalloon } from "../../../app/src/document/types.ts";
import { balloonMarks, centreOfPlace, placeAt, placeBalloons, spotsWanted, tipShare, type BalloonDrawing, type PlacedBalloons } from "../../../app/src/drawing/balloons.ts";
import { curvePoints } from "../../../app/src/drawing/callouts.ts";
import { textBoxOf } from "../../../app/src/drawing/clear.ts";
import type { FlatPoint } from "../../../app/src/drawing/curves.ts";
import { EDGE_CLEAR, crosses, type Segment } from "../../../app/src/drawing/dimension.ts";
import { lineCurve, stroke, text } from "../../../app/src/drawing/marks.ts";
import type { SceneBox, SceneMark } from "../../../app/src/drawing/types.ts";
import { assembly, box, numbersFor, sideTable, type Assembly, type Box } from "./box-assembly.ts";
import { measure } from "./sheet-helpers.ts";

const draw = (a: Assembly, balloons: readonly DrawingBalloon[]): BalloonDrawing => balloonMarks({ balloons, rows: a.rows, bodies: a.bodies, views: a.views, room: a.room, measure });

function toSegment(p: FlatPoint, a: FlatPoint, b: FlatPoint): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

/** The lines of the numbers as they are drawn. */
const leadersOf = (a: Assembly, balloons: readonly DrawingBalloon[]): Segment[] =>
  draw(a, balloons).marks.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c): Segment[] => (c.kind === "line" ? [[c.start, c.end]] : [])) : []));

/** How near a line comes to a box, looked at every tenth of a millimetre. */
function nearness([p, q]: Segment, box: SceneBox): number {
  const steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * 10) + 1;
  let least = Infinity;
  for (let i = 0; i <= steps; i++) {
    const x = p.x + ((q.x - p.x) * i) / steps, y = p.y + ((q.y - p.y) * i) / steps;
    least = Math.min(least, Math.hypot(Math.max(box.x - x, 0, x - box.x - box.width), Math.max(box.y - y, 0, y - box.y - box.height)));
  }
  return least;
}

/** The same sheet with a dimension under every side view and one left of it, as the program sets them first: a line with its two extension lines and its number. */
function dimensioned(a: Assembly): Assembly {
  const marks: SceneMark[] = a.views.filter((_, i) => a.sheet.views[i]!.kind !== "pictorial").flatMap((v, i) => {
    const { x, y, width, height } = v.paper!;
    const who = { kind: "dimension" as const, id: `zd${i}` };
    const low = y + height + 7, left = x - 7;
    return [
      stroke(who, [lineCurve(x, low, x + width, low), lineCurve(x, y + height + 1, x, low + 2), lineCurve(x + width, y + height + 1, x + width, low + 2)]),
      text(who, "800", x + width / 2, low - 1, { anchor: "middle" }),
      stroke(who, [lineCurve(left, y, left, y + height), lineCurve(x - 1, y, left - 2, y), lineCurve(x - 1, y + height, left - 2, y + height)]),
      text(who, "720", left - 1, y + height / 2, { anchor: "end" }),
    ];
  });
  return { ...a, scene: { ...a.scene, marks: [...a.scene.marks, ...marks] } };
}

const dimensionLines = (a: Assembly): Segment[] =>
  a.scene.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "dimension" ? m.curves.flatMap((c): Segment[] => (c.kind === "line" ? [[c.start, c.end]] : [])) : []));

/** How many numbers have a line that crosses a dimension. */
const crossing = (a: Assembly, balloons: readonly DrawingBalloon[]): number => leadersOf(a, balloons).filter((l) => dimensionLines(a).some((d) => crosses(l, d))).length;

/** What is wrong with the numbers of a sheet, read from the drawn marks alone. */
function problems(a: Assembly, placed: PlacedBalloons): string[] {
  const out: string[] = [];
  const drawn = draw(a, placed.balloons);
  const circles = drawn.marks.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c) => (c.kind === "circle" ? [c] : [])) : []));
  const edges = a.scene.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "line" ? m.curves : []));
  const { frame, title } = a.room;
  circles.forEach((c, i) => {
    const { x, y } = c.center, r = c.radius;
    if (x - r < frame.x || y - r < frame.y || x + r > frame.x + frame.width || y + r > frame.y + frame.height) out.push(`circle ${i} leaves the frame`);
    if (Math.hypot(Math.max(title.x - x, 0, x - title.x - title.width), Math.max(title.y - y, 0, y - title.y - title.height)) < r) out.push(`circle ${i} covers the title block`);
    for (const other of circles.slice(i + 1)) if (Math.hypot(other.center.x - x, other.center.y - y) < r + other.radius) out.push(`circle ${i} overlaps another`);
    for (const curve of edges) {
      const points = curvePoints(curve);
      if (points.some((p, k) => k > 0 && toSegment(c.center, points[k - 1]!, p) < r + EDGE_CLEAR - 1e-3)) out.push(`circle ${i} is within 1 mm of an edge`);
    }
  });
  const words = a.scene.marks.flatMap((m) => (m.kind === "text" && !m.screenOnly ? [textBoxOf(m, measure)] : []));
  const names = a.scene.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "view" && !m.owner.sign ? [textBoxOf(m, measure)] : []));
  circles.forEach((c, i) => {
    if (names.some((n) => nearness([c.center, c.center], n) < c.radius + 2.5 - 1e-3)) out.push(`circle ${i} is within 2.5 mm of the name of a view`);
  });
  leadersOf(a, placed.balloons).forEach((leader, i) => {
    // A line that ends right beside a word cannot keep away from it.
    if (words.some((w) => nearness([leader[1], leader[1]], w) >= 1 && nearness(leader, w) < 0.98)) out.push(`line ${i} is within 1 mm of a word`);
  });
  const onSheet = drawn.marks.flatMap((m) => (m.kind === "text" && !m.screenOnly ? [Number(m.text)] : []));
  const named = placed.unplaced.map((u) => u.number);
  for (const row of a.rows) {
    const times = onSheet.filter((n) => n === row.number).length + named.filter((n) => n === row.number).length;
    if (times !== 1) out.push(`number ${row.number} is on the sheet or named ${times} times`);
  }
  return out;
}

/** A small generator that gives the same numbers for the same seed. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomBoxes(seed: number, count: number): Box[] {
  const next = random(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const step = (most: number) => Math.round((next() * most) / 10) * 10;
  return Array.from({ length: count }, (_, i) => {
    const size = [pick([40, 80, 200, 400, 600, 900]), pick([20, 50, 80, 300, 500]), pick([10, 19, 40, 200, 700])];
    const [x, y, z] = [step(1200), step(800), step(900)];
    return box(`Teil ${i}`, pick(["Buche", "Eiche"]), x, x + size[0]!, y, y + size[1]!, z, z + size[2]!);
  });
}

describe("numbers for the side table", () => {
  const a = assembly(sideTable());
  const placed = numbersFor(a);
  const drawn = draw(a, placed.balloons);

  it("sets one number for each of the five parts, in the pictorial view, without any overlap", () => {
    expect(a.rows).toHaveLength(5);
    expect(placed.unplaced).toEqual([]);
    expect(placed.balloons.map((b) => b.view)).toEqual(Array(5).fill("z2"));
    expect(placed.balloons.every((b) => b.automatic === true && b.tip === undefined)).toBe(true);
    expect(problems(a, placed)).toEqual([]);
    expect([...drawn.states.values()]).toEqual(Array(5).fill("ok"));
    expect(drawn.unnumbered).toEqual([]);
    expect(drawn.crowded).toEqual([]);
  });

  it("draws for each a circle, a straight line, a dot and its number", () => {
    for (const b of placed.balloons) {
      const own = drawn.marks.filter((m) => m.owner.kind === "table" && m.owner.id === b.id);
      expect(own.map((m) => m.kind)).toEqual(["stroke", "fill", "stroke", "text"]);
    }
  });

  it("is the same for the same input and valid in a document", () => {
    expect(numbersFor(a)).toEqual(placed);
    const parts = a.rows.map((r) => ({ id: r.part!, number: r.number!, bodies: [...r.bodies], count: r.count }));
    expect(
      drawingProblems({ format: DOCUMENT_FORMAT_SURFACES, settings: { lengthUnit: "mm" }, drawings: [{ ...a.drawing, sheets: [{ ...a.sheet, balloons: [...placed.balloons] }], parts }] }),
    ).toEqual([]);
  });

  it("asks for one place of every part before a second one", () => {
    const wanted = spotsWanted(a.rows, a.bodies, 7);
    expect(wanted).toHaveLength(7);
    const partOf = (entry: number) => a.rows.find((r) => r.bodies.includes(a.bodies[entry]!.body))!.number;
    expect(new Set(wanted.slice(0, 5).map(partOf)).size).toBe(5);
  });

  it("keeps a number the user moved where it is and sets no second one for its part", () => {
    const moved: DrawingBalloon = { ...placed.balloons[0]!, id: "z500", place: placeAt(a.views[0]!.paper!, { x: 200, y: 40 }) };
    delete moved.automatic;
    let n = 600;
    const again = placeBalloons({ rows: a.rows, bodies: a.bodies, views: a.views, scene: a.scene, room: a.room, measure, kept: [moved], newId: () => `z${++n}` });
    expect(again.balloons.map((b) => b.part).sort()).toEqual(placed.balloons.slice(1).map((b) => b.part).sort());
    const all = draw(a, [moved, ...again.balloons]);
    expect(all.circles.get("z500")!.centre.x).toBeCloseTo(200, 2);
    expect(all.circles.get("z500")!.centre.y).toBeCloseTo(40, 2);
    expect(all.crowded).toEqual([]);
  });

  it("puts a place beside the side it lies furthest out of, and back", () => {
    const view = { x: 100, y: 100, width: 80, height: 60 };
    for (const [point, side] of [[{ x: 80, y: 120 }, "left"], [{ x: 200, y: 130 }, "right"], [{ x: 150, y: 70 }, "above"], [{ x: 110, y: 190 }, "below"], [{ x: 105, y: 130 }, "left"]] as const) {
      const place = placeAt(view, point);
      expect(place.side).toBe(side);
      expect(centreOfPlace(view, place)).toEqual(point);
    }
  });

  it("ends a line at the chosen share of the body when the user dragged its end", () => {
    const b = placed.balloons[0]!;
    const plain = draw(a, [b]);
    const tip = draw(a, [{ ...b, tip: { u: 0.5, v: 0.5 } }]);
    expect(tip.states.get(b.id)).toBe("ok");
    expect(tip.marks).not.toEqual(plain.marks);
    expect(tipShare({ x: 10, y: 20, width: 40, height: 10 }, { x: 20, y: 22 })).toEqual({ u: 0.25, v: 0.8 });
    expect(tipShare({ x: 10, y: 20, width: 40, height: 10 }, { x: 0, y: 99 })).toEqual({ u: 0, v: 0 });
  });

  it("shows a number on the screen only when its body is gone, and names the part", () => {
    const b = { ...placed.balloons[0]!, at: { body: "b99" } };
    const lost = draw(a, [b]);
    expect(lost.states.get(b.id)).toBe("lost");
    expect(lost.marks.every((m) => m.screenOnly === true)).toBe(true);
    expect(lost.marks.filter((m) => m.kind === "stroke")).toHaveLength(1);
    expect(lost.unnumbered.find((u) => u.part === b.part)!.reason).toBe("lost");
    expect(lost.unnumbered).toHaveLength(5);
    expect(lost.unnumbered.filter((u) => u.reason === "none")).toHaveLength(4);
  });

  it("draws no number of a row that is left out of the list", () => {
    const rows = a.rows.map((r) => (r.number === 1 ? { ...r, off: true as const } : r));
    const out = balloonMarks({ balloons: placed.balloons, rows, bodies: a.bodies, views: a.views, room: a.room, measure });
    expect(out.circles.size).toBe(4);
    expect(out.unnumbered).toEqual([]);
  });

  it("waits for the places the engine has not told yet", () => {
    const views = a.views.map((v) => ({ id: v.id, paper: v.paper, lines: v.lines }));
    expect(placeBalloons({ rows: a.rows, bodies: a.bodies, views, scene: a.scene, room: a.room, measure, kept: [], newId: () => "z7" }).unplaced.map((u) => u.reason)).toEqual(Array(5).fill("pending"));
    expect([...balloonMarks({ balloons: placed.balloons, rows: a.rows, bodies: a.bodies, views, room: a.room, measure }).states.values()]).toEqual(Array(5).fill("pending"));
  });
});

describe("the lines of the numbers and the dimensions", () => {
  // One board seen from the front: its number would go below, where the dimension is.
  const plain = assembly([box("Brett", "Buche", 0, 800, 0, 19, 0, 300)], "A3", true, ["front"]);

  /** The sheet with these lines as dimension or extension lines. */
  const withLines = (lines: ReturnType<typeof lineCurve>[]): Assembly => ({ ...plain, scene: { ...plain.scene, marks: [...plain.scene.marks, stroke({ kind: "dimension", id: "zd9" }, lines)] } });
  const { x, y, width, height } = plain.views[0]!.paper!;

  it("takes the side as near where its line crosses no dimension", () => {
    const a = dimensioned(plain);
    const placed = numbersFor(a);
    expect(problems(a, placed)).toEqual([]);
    expect(crossing(a, placed.balloons)).toBe(0);
    expect(placed.balloons[0]!.place.side).toBe("above");
  });

  it("keeps the nearest sides and crosses their dimension when only a farther side is free", () => {
    const a = withLines([lineCurve(x - 5, y - 3, x + width + 5, y - 3), lineCurve(x - 5, y + height + 3, x + width + 5, y + height + 3)]);
    const placed = numbersFor(a);
    expect(problems(a, placed)).toEqual([]);
    expect(crossing(a, placed.balloons)).toBe(1);
    expect(placed.balloons[0]!.place).toEqual(numbersFor(plain).balloons[0]!.place);
  });

  it("keeps its circle and its line away from the name of a view", () => {
    const at = x + width / 2 - 1.5, names = [y - 4, y + height + 7].map((base) => text({ kind: "view", id: plain.views[0]!.id }, "Vorderansicht", at, base, { anchor: "end" }));
    const a: Assembly = { ...plain, scene: { ...plain.scene, marks: [...plain.scene.marks, ...names] } };
    const placed = numbersFor(a), [leader] = leadersOf(a, placed.balloons);
    expect(problems(a, placed)).toEqual([]);
    for (const name of names) expect(nearness(leader!, textBoxOf(name, measure))).toBeGreaterThanOrEqual(2.4);
  });

  it("does not let its line run along an extension line", () => {
    const beside = x + width / 2 + 0.5;
    const pieces: Segment[] = [[{ x: beside, y: y - 4 }, { x: beside, y: y - 2 }], [{ x: beside, y: y + height + 2 }, { x: beside, y: y + height + 4 }]];
    const a = withLines(pieces.map(([from, to]) => lineCurve(from.x, from.y, to.x, to.y)));
    const placed = numbersFor(a);
    const [leader] = leadersOf(a, placed.balloons);
    expect(placed.balloons[0]!.place.side).toBe(numbersFor(plain).balloons[0]!.place.side);
    for (const piece of pieces) expect(Math.min(...piece.map((end) => toSegment(end, ...leader!)))).toBeGreaterThanOrEqual(1);
  });

  it("crosses a dimension when there is one on every side, and is set all the same", () => {
    // Four lines that run past each other at the corners, as dimension and extension lines do.
    const ring = [lineCurve(x - 5, y - 3, x + width + 5, y - 3), lineCurve(x + width + 3, y - 5, x + width + 3, y + height + 5), lineCurve(x + width + 5, y + height + 3, x - 5, y + height + 3), lineCurve(x - 3, y + height + 5, x - 3, y - 5)];
    const a = withLines(ring);
    const placed = numbersFor(a);
    expect(placed.unplaced).toEqual([]);
    expect(crossing(a, placed.balloons)).toBe(1);
    expect(placed.balloons[0]!.place).toEqual(numbersFor(plain).balloons[0]!.place);
  });
});

describe("numbers that cannot be set", () => {
  it("names a part no view shows", () => {
    // A small block inside a large one.
    const a = assembly([box("Kasten", "Buche", 0, 600, 0, 400, 0, 300), box("Innen", "Buche", 100, 200, 100, 200, 100, 200)]);
    const placed = numbersFor(a);
    const inner = a.rows.find((r) => r.name === "Innen")!;
    expect(placed.unplaced).toEqual([{ part: inner.part, number: inner.number, reason: "hidden" }]);
    expect(problems(a, placed)).toEqual([]);
  });

  it("keeps the number of a part that is not seen any more, at a free place and without a line", () => {
    const a = assembly([box("Kasten", "Buche", 0, 600, 0, 400, 0, 300), box("Innen", "Buche", 100, 200, 100, 200, 100, 200)]);
    const inner = a.rows.find((r) => r.name === "Innen")!.part!;
    let n = 0;
    const placed = placeBalloons({ rows: a.rows, bodies: a.bodies, views: a.views, scene: a.scene, room: a.room, measure, kept: [], had: new Set([inner]), newId: () => `z${++n}` });
    expect(placed.unplaced).toEqual([]);
    const own = placed.balloons.find((b) => b.part === inner)!;
    expect(own).toMatchObject({ automatic: true });
    const drawn = draw(a, placed.balloons);
    expect(drawn.states.get(own.id)).toBe("hidden");
    expect(drawn.crowded).toEqual([]);
  });

  it("takes a part that is hidden in the first view to a view that shows it", () => {
    // A board behind a wall that the pictorial view from above the front cannot see, but the view from the left can.
    const a = assembly([box("Wand", "Buche", 0, 1400, 0, 20, 0, 1000), box("Hinten", "Buche", 400, 600, 500, 520, 0, 100)]);
    const placed = numbersFor(a);
    expect(placed.unplaced).toEqual([]);
    expect(placed.balloons.find((b) => b.at.body === "b2")!.view).not.toBe("z2");
    expect(problems(a, placed)).toEqual([]);
  });

  it("says which numbers found no room on a full sheet instead of laying them on each other", () => {
    const many = Array.from({ length: 220 }, (_, i) => box(`T${i}`, "Buche", (i % 30) * 60, (i % 30) * 60 + 20 + i / 10, 0, 40, Math.floor(i / 30) * 60, Math.floor(i / 30) * 60 + 30));
    const a = assembly(many, "A4", false, ["front"]);
    const placed = numbersFor(a);
    expect(placed.unplaced.some((u) => u.reason === "noRoom")).toBe(true);
    expect(placed.balloons.length).toBeGreaterThan(20);
    expect(problems(a, placed)).toEqual([]);
  }, 60_000);
});

describe("random assemblies", () => {
  const PAPERS = [["A4", true], ["A3", true], ["A2", true], ["A4", false]] as const;
  it.each(Array.from({ length: 48 }, (_, i) => i + 1))("keep every rule (seed %i)", (seed) => {
    const [paper, landscape] = PAPERS[seed % PAPERS.length]!;
    const a = assembly(randomBoxes(seed, 2 + ((seed * 7) % 40)), paper, landscape);
    const placed = numbersFor(a);
    expect(problems(a, placed)).toEqual([]);
    expect(placed.unplaced.filter((u) => u.reason !== "hidden")).toEqual([]);
    // With dimensions below and left of the side views every rule holds as well.
    const measured = dimensioned(a);
    const clear = numbersFor(measured);
    expect(problems(measured, clear)).toEqual([]);
    expect(clear.unplaced.filter((u) => u.reason !== "hidden")).toEqual([]);
  });
});
