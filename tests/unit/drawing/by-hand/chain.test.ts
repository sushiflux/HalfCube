// Chain and baseline dimensions made in one go: on all four sides of a view, the rows they take, what cannot be measured, and that the sheet shows them as ordinary ones.
import { describe, expect, it } from "vitest";
import { drawingProblems } from "../../../../app/src/document/drawings.ts";
import type { DrawingDimension, DrawingSheet } from "../../../../app/src/document/types.ts";
import { chainAxes, chainPlaceAt, isChainRefusal, makeChain, type Chain, type ChainInput } from "../../../../app/src/drawing/by-hand/chain.ts";
import type { LinearPlace } from "../../../../app/src/drawing/dimension.ts";
import { rowOffset } from "../../../../app/src/drawing/paper.ts";
import { buildScene } from "../../../../app/src/drawing/scene.ts";
import { basisOf } from "../../../../app/src/drawing/viewspace.ts";
import { drawingOf, storedSheet, worktopAsShown } from "../sheet-helpers.ts";
import { level, upright, view } from "./shapes-of.ts";

const front = basisOf("front");
// Clicked in this order: 30, 0, 100, 70.
const upr = [upright("a", 30), upright("b", 0), upright("c", 100), upright("d", 70)];
const lev = [level("e", 20), level("f", 0), level("g", 50), level("h", 35)];

const made = (over: Partial<ChainInput>): Chain => {
  const result = makeChain({ kind: "chain", view: "z1", basis: front, axis: "horizontal", place: { kind: "row", side: "below", row: 0 }, refs: upr, ...over });
  if (isChainRefusal(result)) throw new Error(result.reason);
  return result;
};
const names = (list: Chain["dimensions"]) => list.map((d) => [(d.a as { edge: string }).edge, (d.b as { edge: string }).edge, d.was]);
const places = (list: Chain["dimensions"]) => list.map((d) => d.place);

describe.each([
  ["above", "horizontal", upr],
  ["below", "horizontal", upr],
  ["left", "vertical", lev],
  ["right", "vertical", lev],
] as const)("on the side %s", (side, axis, refs) => {
  const place: LinearPlace = { kind: "row", side, row: 1 };

  it("makes a chain from reference to reference in the order along the view, all in one row", () => {
    const { dimensions, skipped } = made({ axis, place, refs });
    expect(skipped).toEqual([]);
    expect(names(dimensions)).toEqual(axis === "horizontal" ? [["b", "a", 30], ["a", "d", 40], ["d", "c", 30]] : [["f", "e", 20], ["e", "h", 15], ["h", "g", 15]]);
    expect(places(dimensions)).toEqual([place, place, place]);
    expect(dimensions.map((d) => d.textAt)).toEqual(["a", undefined, undefined]);
    for (const d of dimensions) expect([d.view, d.kind, d.axis, d.automatic, d.bracket]).toEqual(["z1", "distance", axis, undefined, undefined]);
  });

  it("makes a baseline set from the reference clicked first, the shortest inside", () => {
    const { dimensions } = made({ kind: "baseline", axis, place, refs });
    // Horizontal: the base is at 30; 0 and 70 lie on its two sides, 100 beyond 70.
    expect(names(dimensions)).toEqual(axis === "horizontal" ? [["a", "b", 30], ["a", "d", 40], ["a", "c", 70]] : [["e", "h", 15], ["e", "f", 20], ["e", "g", 30]]);
    const rows = dimensions.map((d) => (d.place as { row: number }).row);
    // Each side of the base has its own rows.
    expect(rows).toEqual([1, 1, 2]);
    for (const d of dimensions) expect(d.textAt).toBeUndefined();
  });
});

describe("what a set is made of", () => {
  it("stacks a baseline set whose line was put at a distance of its own", () => {
    const refs = [upright("a", 0), upright("b", 10), upright("c", 30)];
    const { dimensions } = made({ kind: "baseline", refs, place: { kind: "line", side: "below", offset: 12.5 } });
    expect(places(dimensions)).toEqual([{ kind: "line", side: "below", offset: 12.5 }, { kind: "line", side: "below", offset: 19.5 }]);
    expect(rowOffset(1) - rowOffset(0)).toBe(7);
  });

  it("measures a single pair without moving its text", () => {
    const { dimensions } = made({ refs: [upright("a", 50), upright("b", 10)] });
    expect(names(dimensions)).toEqual([["b", "a", 40]]);
    expect(dimensions[0]!.textAt).toBeUndefined();
  });

  it("takes a place only once and says which click added nothing", () => {
    const refs = [upright("a", 0), upright("b", 20), upright("c", 20.0004, 60, 90), upright("d", 45)];
    const result = made({ refs });
    expect(result.skipped).toEqual([2]);
    expect(names(result.dimensions)).toEqual([["a", "b", 20], ["b", "d", 25]]);
  });

  it("counts places a thousandth of a millimetre and more apart as two", () => {
    expect(made({ refs: [upright("a", 0), upright("b", 0.002)] }).dimensions).toHaveLength(1);
    expect(makeChain({ kind: "chain", view: "z1", basis: front, axis: "horizontal", place: { kind: "row", side: "below", row: 0 }, refs: [upright("a", 0), upright("b", 0.0005)] })).toEqual({ reason: "tooFew" });
  });

  it("refuses what it cannot measure, and names it", () => {
    const input = { kind: "chain", view: "z1", basis: front, axis: "horizontal", place: { kind: "row", side: "below", row: 0 } } as const;
    expect(makeChain({ ...input, refs: [upr[0]!] })).toEqual({ reason: "tooFew" });
    expect(makeChain({ ...input, refs: [] })).toEqual({ reason: "tooFew" });
    // A level edge has no single place across.
    expect(makeChain({ ...input, refs: [upr[0]!, level("f", 10), upr[2]!] })).toEqual({ reason: "notMeasurable", at: 1 });
    expect(makeChain({ ...input, basis: "pictorial", refs: upr })).toEqual({ reason: "view" });
    expect(makeChain({ ...input, place: { kind: "row", side: "left", row: 0 }, refs: upr })).toEqual({ reason: "place" });
    expect(makeChain({ ...input, axis: "vertical", refs: lev })).toEqual({ reason: "place" });
  });

  it("ends at the last row and the largest distance a document holds", () => {
    const refs = [upright("a", 0), upright("b", 10), upright("c", 30)];
    const input = { kind: "baseline", view: "z1", basis: front, axis: "horizontal", refs } as const;
    expect(isChainRefusal(makeChain({ ...input, place: { kind: "row", side: "below", row: 999 } }))).toBe(false);
    expect(makeChain({ ...input, place: { kind: "row", side: "below", row: 1000 } })).toEqual({ reason: "place" });
    expect(isChainRefusal(makeChain({ ...input, place: { kind: "line", side: "below", offset: 1993 } }))).toBe(false);
    expect(makeChain({ ...input, place: { kind: "line", side: "below", offset: 1993.5 } })).toEqual({ reason: "place" });
  });
});

describe("where the line goes", () => {
  const box = view();

  it("knows in which directions the references can be measured", () => {
    expect(chainAxes(front, upr)).toEqual(["horizontal"]);
    expect(chainAxes(front, lev)).toEqual(["vertical"]);
    expect(chainAxes(front, [upr[0]!, lev[0]!])).toEqual([]);
    expect(chainAxes(front, [upr[0]!])).toEqual([]);
  });

  it("measures level above and below the view and upright beside it", () => {
    const both = ["horizontal", "vertical"] as const;
    expect(chainPlaceAt(box, { x: 150, y: box.y - rowOffset(0) }, both)).toEqual({ axis: "horizontal", place: { kind: "row", side: "above", row: 0 } });
    expect(chainPlaceAt(box, { x: 150, y: box.y + box.height + rowOffset(2) }, both)).toEqual({ axis: "horizontal", place: { kind: "row", side: "below", row: 2 } });
    expect(chainPlaceAt(box, { x: box.x - rowOffset(1), y: 90 }, both)).toEqual({ axis: "vertical", place: { kind: "row", side: "left", row: 1 } });
    expect(chainPlaceAt(box, { x: box.x + box.width + rowOffset(0), y: 90 }, both)).toEqual({ axis: "vertical", place: { kind: "row", side: "right", row: 0 } });
    // Only one direction is possible: the pointer beside the view does not change it.
    expect(chainPlaceAt(box, { x: box.x - 30, y: 90 }, ["horizontal"])!.axis).toBe("horizontal");
    expect(chainPlaceAt(box, { x: 0, y: 0 }, [])).toBeUndefined();
  });

  it("snaps to a line of the same side and leaves that one alone", () => {
    const others = { horizontal: [{ kind: "line", side: "below", offset: 13.3 }] } as const;
    const before = JSON.stringify(others);
    const found = chainPlaceAt(box, { x: 150, y: box.y + box.height + 13 }, ["horizontal"], others);
    expect(found!.place).toEqual({ kind: "line", side: "below", offset: 13.3 });
    expect(JSON.stringify(others)).toBe(before);
  });
});

describe("on a sheet", () => {
  const stored = storedSheet("worktop", "base", worktopAsShown);
  const facts = stored.input.answers.facts!;
  const top = stored.sheet.views.find((v) => v.kind === "top")!;
  // The upright edges of the outline of the worktop, seen from above, at both of its ends and in between.
  const refs = facts.levels.filter((l) => l.axis === "x").map((l) => {
    const found = l.edges.find((e) => e.shape.kind === "line" && Math.abs(e.shape.start.y - e.shape.end.y) > 1)!;
    return { anchor: { kind: "edge" as const, at: { body: stored.input.answers.bodies[0]!.body }, edge: found.edge }, shape: found.shape };
  });

  it("is made of ordinary dimensions the document takes, and moves no other", () => {
    expect(refs.length).toBeGreaterThan(2);
    const chain = makeChain({ kind: "chain", view: top.id, basis: basisOf("top"), axis: "horizontal", place: { kind: "row", side: "above", row: 3 }, refs });
    if (isChainRefusal(chain)) throw new Error(chain.reason);
    const added: DrawingDimension[] = chain.dimensions.map((d, i) => ({ ...d, id: `z80${i}` }));
    const sheet: DrawingSheet = { ...stored.sheet, dimensions: [...stored.sheet.dimensions, ...added] };
    expect(drawingProblems({ format: 11, settings: { lengthUnit: "mm" }, drawings: [drawingOf(sheet)] })).toEqual([]);

    const shapes = new Map(refs.map((r) => [(r.anchor as { edge: string }).edge, { state: "ok" as const, shape: r.shape }]));
    const anchors = new Map(stored.input.answers.anchors);
    for (const d of added) anchors.set(d.id, { a: shapes.get((d.a as { edge: string }).edge)!, b: shapes.get((d.b as { edge: string }).edge)! });
    const scene = buildScene({ ...stored.input, sheet, drawing: drawingOf(sheet), answers: { ...stored.input.answers, anchors } });
    for (const d of added) expect(scene.dimensions.get(d.id)).toMatchObject({ state: "ok", value: d.was });
    const old = buildScene(stored.input);
    for (const [id, found] of old.dimensions) expect(scene.dimensions.get(id)).toEqual(found);
  });
});
