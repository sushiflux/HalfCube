import { describe, expect, it } from "vitest";
import type { DrawingDimension } from "../../../../app/src/document/types.ts";
import { isOrdinateRefusal, makeOrdinate, ORIGIN_RADIUS, ordinateZeros, type ShownOrdinate } from "../../../../app/src/drawing/by-hand/ordinate.ts";
import { boxesOverlap, drawOrdinate, offsetOfPlace, type LinearPlace } from "../../../../app/src/drawing/dimension.ts";
import { makesWay } from "../../../../app/src/drawing/give-way.ts";
import { dimensionWords } from "../../../../app/src/drawing/tolerance.ts";
import { measureDimension } from "../../../../app/src/drawing/viewspace.ts";
import { format, measure } from "../sheet-helpers.ts";
import { CORNER, PLATE_HOLES, TOP, cornerRef, edgeRefOf, holeRef, inputOf, made, paperOf, withIds } from "../hole-plate.ts";

const paper = paperOf();
const refs = [...PLATE_HOLES, CORNER];
/** The drawn dimension as the sheet would draw it. */
function drawn(d: DrawingDimension, all = refs) {
  const shape = (which: "a" | "b") => all.find((r) => JSON.stringify(r.anchor) === JSON.stringify(d[which]))!.shape;
  const found = measureDimension(d, TOP, shape("a"), shape("b"))!;
  if (found.geometry.kind !== "linear") throw new Error("not linear");
  const { text } = dimensionWords(d, found.value, format);
  return { d, geometry: found.geometry, text, drawn: drawOrdinate(paper, found.geometry, d.place as LinearPlace, text, measure(text, 3.5, false)) };
}

const textsBy = (list: readonly DrawingDimension[], axis: "horizontal" | "vertical") => list.filter((d) => d.axis === axis).map((d) => drawn(d).text);

describe("making ordinate dimensions", () => {
  it("makes all numbers in one go, unsigned, from the origin outwards", () => {
    const { dimensions, holes, skipped } = made();
    const all = withIds(made());
    expect(textsBy(all, "horizontal")).toEqual(["10", "36", "66", "67,5", "90"]);
    expect(textsBy(all, "vertical")).toEqual(["10", "22", "35", "48", "60"]);
    expect(dimensions.every((d) => d.ordinate === true && d.kind === "distance" && d.a === CORNER.anchor)).toBe(true);
    expect(dimensions.map((d) => d.was)).toEqual([10, 36, 66, 67.5, 90, 10, 22, 35, 48, 60]);
    expect(holes).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(skipped).toEqual([]);
  });

  it("puts them on the side the origin is on", () => {
    const low = made().dimensions;
    expect(low.filter((d) => d.axis === "horizontal").every((d) => (d.place as LinearPlace).side === "below")).toBe(true);
    expect(low.filter((d) => d.axis === "vertical").every((d) => (d.place as LinearPlace).side === "left")).toBe(true);
    const high = made({ origin: [cornerRef("v2", 100, 70)] }).dimensions;
    expect(high.filter((d) => d.axis === "horizontal").every((d) => (d.place as LinearPlace).side === "above")).toBe(true);
    expect(high.filter((d) => d.axis === "vertical").every((d) => (d.place as LinearPlace).side === "right")).toBe(true);
    // Distances to the left of and below the origin have no sign on the dimension.
    expect(high.map((d) => d.was)).toEqual([10, 32.5, 34, 64, 90, 10, 22, 35, 48, 60]);
  });

  it("starts each line at the hole nearest to the numbers", () => {
    const by = (axis: "horizontal" | "vertical", was: number) => made().dimensions.find((d) => d.axis === axis && d.was === was)!.b;
    // x = 10 is shared by the holes at y = 10 and y = 60; y = 10 by those at x = 10 and x = 90.
    expect(by("horizontal", 10)).toBe(PLATE_HOLES[0]!.anchor);
    expect(by("horizontal", 90)).toBe(PLATE_HOLES[3]!.anchor);
    expect(by("vertical", 10)).toBe(PLATE_HOLES[0]!.anchor);
    expect(by("vertical", 60)).toBe(PLATE_HOLES[1]!.anchor);
  });

  it("gives numbers that would touch a row further out, and none of them ever another place", () => {
    const places = made().dimensions.filter((d) => d.axis === "horizontal").map((d) => offsetOfPlace(d.place as LinearPlace));
    expect(places).toEqual([10, 10, 10, places[3]!, 10]);
    expect(places[3]).toBeGreaterThan(10);
    expect(made().dimensions.filter((d) => d.axis === "vertical").every((d) => d.place.kind === "row" && d.place.row === 0)).toBe(true);
  });

  it("keeps every number at least 1 mm from every other, also for a crowd", () => {
    const crowd = Array.from({ length: 12 }, (_, i) => holeRef(`c${i}`, 20 + i * 0.8, 10 + i * 0.8, 1));
    const result = withIds(made({ holes: crowd }));
    const boxes = result.map((d) => drawn(d, [...crowd, CORNER]).drawn.textBox);
    expect(boxes.filter((a, i) => boxes.some((b, k) => i < k && boxesOverlap(a, b, 0.999)))).toEqual([]);
    expect(new Set(result.filter((d) => d.axis === "horizontal").map((d) => offsetOfPlace(d.place as LinearPlace))).size).toBeGreaterThan(2);
  });

  it("takes two straight edges or a round hole as origin", () => {
    const edges = made({ origin: [edgeRefOf("left", 0, 0, 0, 70), edgeRefOf("bottom", 0, 0, 100, 0)] });
    expect(edges.dimensions.map((d) => d.was)).toEqual(made().dimensions.map((d) => d.was));
    expect(edges.originX.anchor).toEqual({ kind: "edge", at: { body: "b1" }, edge: "left" });
    expect(edges.originY?.anchor).toEqual({ kind: "edge", at: { body: "b1" }, edge: "bottom" });
    expect(edges.dimensions[0]!.a).toBe(edges.originX.anchor);
    expect(edges.dimensions.at(-1)!.a).toBe(edges.originY!.anchor);
    // The other way round gives the same.
    expect(made({ origin: [edgeRefOf("bottom", 0, 0, 100, 0), edgeRefOf("left", 0, 0, 0, 70)] }).dimensions.map((d) => d.was)).toEqual(edges.dimensions.map((d) => d.was));
    const round = made({ origin: [PLATE_HOLES[4]!], holes: PLATE_HOLES.filter((_, i) => i !== 4) });
    expect(round.originY).toBeUndefined();
    expect(round.dimensions.filter((d) => d.axis === "horizontal").map((d) => d.was)).toEqual([26, 30, 31.5, 54]);
  });

  it("says nothing for what lies level with the origin and counts one hole once", () => {
    const result = made({ holes: [holeRef("a", 0, 20, 4), holeRef("b", 30, 0, 4), holeRef("b2", 30, 0, 4, 0)] });
    expect(result.dimensions.map((d) => [d.axis, d.was])).toEqual([["horizontal", 30], ["vertical", 20]]);
    expect(result.holes).toEqual([0, 1]);
    expect(result.skipped).toEqual([2]);
  });

  it("refuses what cannot be measured", () => {
    expect(makeOrdinate(inputOf({ basis: "pictorial" }))).toEqual({ reason: "view" });
    expect(makeOrdinate(inputOf({ origin: [edgeRefOf("left", 0, 0, 0, 70)] }))).toEqual({ reason: "origin", at: 0 });
    expect(makeOrdinate(inputOf({ origin: [CORNER, edgeRefOf("left", 0, 0, 0, 70)] }))).toEqual({ reason: "origin", at: 1 });
    expect(makeOrdinate(inputOf({ holes: [PLATE_HOLES[0]!, cornerRef("v1", 100, 0)] }))).toEqual({ reason: "notHole", at: 1 });
    expect(makeOrdinate(inputOf({ holes: [] }))).toEqual({ reason: "nothing" });
    expect(makeOrdinate(inputOf({ holes: [holeRef("on", 0, 0, 4)] }))).toEqual({ reason: "nothing" });
    const many = Array.from({ length: 101 }, (_, i) => holeRef(`m${i}`, 1 + (i % 20) * 4, 1 + Math.floor(i / 20) * 4, 1));
    expect(makeOrdinate(inputOf({ holes: many }))).toEqual({ reason: "tooMany" });
    expect(isOrdinateRefusal(makeOrdinate(inputOf({ holes: many.slice(1) })))).toBe(false);
  });

  it("keeps the order whatever the scale and writes inches like the sheet", () => {
    expect(made({ paper: paperOf(10) }).dimensions.map((d) => d.b)).toEqual(made().dimensions.map((d) => d.b));
    const inch = { ...format, settings: { lengthUnit: "in" as const } };
    const widths = made({ format: inch }).dimensions;
    expect(widths.map((d) => d.was)).toEqual(made().dimensions.map((d) => d.was));
    expect(dimensionWords(widths[0]!, widths[0]!.was, inch).text).toBe("0,394");
  });
});

describe("adding more later", () => {
  const first = withIds(made({ holes: PLATE_HOLES.slice(0, 5) }));
  const numbers = new Map(first.map((d) => [d.id, drawn(d).drawn.textBox]));

  it("leaves every dimension as it is and fits the new numbers into the same rows", () => {
    const before = structuredClone(first);
    const added = made({ holes: PLATE_HOLES.slice(5), dimensions: first, numbers });
    expect(first).toEqual(before);
    const places = added.dimensions.filter((d) => d.axis === "horizontal").map((d) => [d.was, offsetOfPlace(d.place as LinearPlace)]);
    expect(places[0]).toEqual([66, 10]);
    expect((places[1] as number[])[1]).toBeGreaterThan(10);
  });

  it("stands behind the dimension lines that are on that side already", () => {
    const line: DrawingDimension = { id: "z2", view: "z1", kind: "distance", a: CORNER.anchor, b: PLATE_HOLES[0]!.anchor, axis: "horizontal", place: { kind: "row", side: "below", row: 0 }, was: 10 };
    const result = made({ dimensions: [line] }).dimensions;
    expect(result.find((d) => d.axis === "horizontal")!.place).toEqual({ kind: "row", side: "below", row: 1 });
    expect(result.find((d) => d.axis === "vertical")!.place).toEqual({ kind: "row", side: "left", row: 0 });
    // A dimension of another view or side counts for nothing.
    expect(made({ dimensions: [{ ...line, view: "other" }, { ...line, id: "z3", place: { kind: "row", side: "above", row: 3 } }] }).dimensions[0]!.place).toEqual({ kind: "row", side: "below", row: 0 });
  });
});

describe("drawing an ordinate dimension", () => {
  const all = withIds(made());
  const x = drawn(all.find((d) => d.axis === "horizontal" && d.was === 36)!);
  const y = drawn(all.find((d) => d.axis === "vertical" && d.was === 35)!);

  it("is a straight line from the hole out of the view with the number at its end", () => {
    const centre = paper.at(36, 35), end = paper.y + paper.height + 10;
    expect(x.drawn.extensions).toEqual([[{ x: centre.x, y: centre.y + 2 }, { x: centre.x, y: end }]]);
    expect(x.drawn.lines).toEqual([]);
    expect(x.drawn.arrows).toEqual([]);
    expect(x.drawn.trim).toBe(true);
    expect(x.drawn.text).toMatchObject({ text: "36", upright: true, anchor: "end", at: { x: centre.x + 1.75, y: end + 1 } });
    expect(x.drawn.textBox.y).toBeCloseTo(end + 1);
    expect(x.drawn.textBox.x).toBeCloseTo(centre.x - 1.75);
    expect(y.drawn.extensions).toEqual([[{ x: centre.x - 2, y: centre.y }, { x: paper.x - 10, y: centre.y }]]);
    expect(y.drawn.text).toMatchObject({ text: "35", anchor: "end", at: { x: paper.x - 11, y: centre.y + 1.75 } });
    expect(y.drawn.text.upright).toBeUndefined();
  });

  it("reads upwards above the view and begins at the end on the right", () => {
    const high = withIds(made({ origin: [cornerRef("v2", 100, 70)] }));
    const refsHigh = [...PLATE_HOLES, cornerRef("v2", 100, 70)];
    const top = drawn(high.find((d) => d.axis === "horizontal")!, refsHigh), right = drawn(high.find((d) => d.axis === "vertical")!, refsHigh);
    expect(top.drawn.text).toMatchObject({ anchor: "start", upright: true, at: { y: paper.y - 11 } });
    expect(top.drawn.textBox.y + top.drawn.textBox.height).toBeCloseTo(paper.y - 11);
    expect(right.drawn.text).toMatchObject({ anchor: "start", at: { x: paper.x + paper.width + 11 } });
  });

  it("is broken around a number it would run through", () => {
    const close = [holeRef("p", 20, 10, 1), holeRef("q", 20.3, 30, 1)];
    const set = withIds(made({ holes: close }));
    const [p, q] = set.filter((d) => d.axis === "horizontal").map((d) => drawn(d, [...close, CORNER]).drawn);
    expect(makesWay(q!, [p!.textBox]).extensions.length).toBeGreaterThan(q!.extensions.length);
  });
});

describe("the origin", () => {
  const shown = (list: readonly DrawingDimension[], onPaper: (d: DrawingDimension) => boolean = () => true, all = refs): ShownOrdinate[] =>
    list.map((d) => ({ dimension: d, geometry: drawn(d, all).geometry, onPaper: onPaper(d) }));
  const papers = new Map([["z1", paper]]);
  const zeros = (list: ShownOrdinate[]) => ordinateZeros(list, papers, "0", measure("0", 3.5, false));
  const corner = paper.at(0, 0);

  it("has one circle and a 0 for each direction", () => {
    const found = zeros(shown(withIds(made())));
    expect(found).toHaveLength(2);
    expect(found.map((z) => z.drawn.text.text)).toEqual(["0", "0"]);
    expect(found.flatMap((z) => z.drawn.curves ?? [])).toEqual([{ kind: "circle", center: corner, radius: ORIGIN_RADIUS }]);
    expect(found[0]!.drawn.extensions).toEqual([[{ x: corner.x, y: corner.y + 2 }, { x: corner.x, y: paper.y + paper.height + 10 }]]);
    expect(found.map((z) => z.id)).toEqual(["z10", "z15"]);
  });

  it("belongs to another dimension when the first one is deleted or lost", () => {
    const all = withIds(made());
    expect(zeros(shown(all.filter((d) => d.id !== "z10")))[0]!.id).toBe("z11");
    expect(zeros(shown(all, (d) => d.id !== "z10"))[0]!.id).toBe("z11");
    const none = zeros(shown(all, () => false));
    expect(none.every((z) => !z.onPaper)).toBe(true);
    expect(zeros(shown([]))).toEqual([]);
  });

  it("lies where two edges meet", () => {
    const left = edgeRefOf("left", 0, 0, 0, 70), bottom = edgeRefOf("bottom", 0, 0, 100, 0);
    const set = withIds(made({ origin: [left, bottom] }));
    const found = zeros(shown(set, () => true, [...PLATE_HOLES, left, bottom]));
    expect(found.flatMap((z) => z.drawn.curves ?? [])).toEqual([{ kind: "circle", center: corner, radius: ORIGIN_RADIUS }]);
    expect(found[1]!.drawn.extensions[0]![0]).toEqual({ x: corner.x - 2, y: corner.y });
  });

  it("lies where its own two edges meet, whichever other origin the view has", () => {
    // Neither edge reaches the corner they span, so each needs the numbers of the other direction to tell where it lies.
    const right = edgeRefOf("right", 100, 0, 100, 40), upper = edgeRefOf("upper", 0, 70, 60, 70), all = [...PLATE_HOLES, CORNER, right, upper];
    const other = withIds(made()), own = withIds(made({ origin: [right, upper] })).map((d) => ({ ...d, id: `${d.id}0` }));
    const centres = (list: ShownOrdinate[]) => zeros(list).flatMap((z) => (z.drawn.curves ?? []).map((c) => (c.kind === "circle" ? c.center : null)));
    const meet = paper.at(100, 70);
    expect(centres(shown([...other, ...own], () => true, all))).toEqual([corner, meet]);
    expect(centres(shown([...own, ...other], () => true, all))).toEqual([meet, corner]);
    // What is lost does not say where the origin is: each line begins at the end of its own edge then.
    const lost = zeros(shown([...other, ...own], (d) => other.includes(d) || d.axis === "horizontal", all)).filter((z) => z.onPaper && own.some((d) => d.id === z.id));
    expect(lost.map((z) => z.drawn.curves)).toEqual([[{ kind: "circle", center: paper.at(100, 40), radius: ORIGIN_RADIUS }]]);
  });

  it("has its circle on paper when the numbers of one direction are lost", () => {
    const [x, y] = zeros(shown(withIds(made()), (d) => d.axis === "vertical"));
    expect([x!.onPaper, y!.onPaper]).toEqual([false, true]);
    expect(y!.drawn.curves).toEqual([{ kind: "circle", center: corner, radius: ORIGIN_RADIUS }]);
  });

  it("is kept off by the numbers beside it", () => {
    const near = [holeRef("n", 1, 1, 0.5)];
    const set = withIds(made({ holes: near }));
    const [zero] = zeros(shown(set, () => true, [...near, CORNER]));
    const [own] = set.filter((d) => d.axis === "horizontal").map((d) => drawn(d, [...near, CORNER]).drawn);
    expect(boxesOverlap(zero!.drawn.textBox, own!.textBox, 0.999)).toBe(false);
  });

  it("works for 100 holes", () => {
    const many = Array.from({ length: 100 }, (_, i) => holeRef(`m${i}`, 2 + (i % 10) * 9.5, 2 + Math.floor(i / 10) * 6.5, 1));
    const set = withIds(made({ holes: many }));
    expect(set).toHaveLength(20);
    expect(zeros(shown(set, () => true, [...many, CORNER]))).toHaveLength(2);
  });
});
