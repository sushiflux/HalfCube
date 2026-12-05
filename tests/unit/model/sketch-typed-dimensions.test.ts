// A dimension comes only from a value the user typed (or a command gave): the shapes that take a size from the pointer or from
// their points set no dimension for it. A dimension on top of points that are fixed already would be redundant and the solver would refuse
// the shape. The shapes are made through the real sketch editor on a stand-in solver; the same cases against the real engine are in
// sketch-copy-links-engine.test.ts.
import { describe, expect, it } from "vitest";
import type { Dimension, SketchData } from "../../../app/src/document/types.ts";
import { mm, mirrorLineSketch, openWith } from "./copy-fixture.ts";

const dimensions = (s: SketchData): Dimension[] => s.constraints.filter((c): c is Dimension => "driving" in c);
const kinds = (s: SketchData): string[] => dimensions(s).map((d) => d.kind);

async function open() {
  return openWith({ points: [], lines: [], circles: [], constraints: [] });
}

describe("circle through two or three points", () => {
  it("sets no diameter for the points it is made from", async () => {
    const s = await open();
    expect(await s.editor.addShape("circle3p", { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, p3: { x: 5, y: 5 } })).toEqual({ ok: true });
    expect(await s.editor.addShape("circle2p", { p1: { x: 0, y: 20 }, p2: { x: 10, y: 20 } })).toEqual({ ok: true });
    expect(dimensions(s.now())).toEqual([]);
  });

  it("sets the diameter of the circle of two points when it was typed", async () => {
    const s = await open();
    await s.editor.addShape("circle2p", { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, diameter: mm(10) });
    expect(kinds(s.now())).toEqual(["diameter"]);
  });
});

describe("polygon", () => {
  const inner = { mode: "inner" as const, sides: 6, center: { x: 0, y: 0 }, diameter: mm(20) };
  const outer = { mode: "outer" as const, sides: 6, center: { x: 0, y: 0 }, diameter: mm(20) };
  const edge = { mode: "edge" as const, sides: 6, from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, length: mm(10) };

  it.each([["inner", inner], ["outer", outer], ["edge", edge]])("the %s polygon sets its size as a dimension by default, as a command gives it", async (_name, input) => {
    const s = await open();
    expect(await s.editor.addShape("polygon", input)).toEqual({ ok: true });
    expect(kinds(s.now())).toEqual([input.mode === "edge" ? "distance" : "diameter"]);
  });

  it.each([["inner", inner], ["outer", outer], ["edge", edge]])("the %s polygon sets no dimension for a size that was not typed", async (_name, input) => {
    const s = await open();
    expect(await s.editor.addShape("polygon", { ...input, dimension: false })).toEqual({ ok: true });
    expect(dimensions(s.now())).toEqual([]);
  });

  it("an inner polygon whose first corner is held by a point sets no diameter, typed or not: the held corner fixes the size", async () => {
    const s = await open();
    await s.editor.addShape("point", { at: { x: 10, y: 0 } });
    const held = s.now().points[0]!.id;
    expect(await s.editor.addShape("polygon", { ...inner, firstCorner: { snap: held } })).toEqual({ ok: true });
    expect(dimensions(s.now())).toEqual([]);
  });
});

describe("slot", () => {
  const straight = { kind: "straight" as const, c1: { x: 0, y: 0 }, c2: { x: 20, y: 0 }, width: mm(8) };
  const arc = { kind: "arc" as const, center: { x: 0, y: 0 }, cap1: { x: 20, y: 0 }, cap2: { x: 0, y: 20 }, width: mm(8) };

  it.each([["straight", straight], ["arc", arc]])("the %s slot sets its width as a dimension by default, and none for a width that was not typed", async (_name, input) => {
    const typed = await open();
    expect(await typed.editor.addShape("slot", input)).toEqual({ ok: true });
    expect(kinds(typed.now())).toEqual(["diameter"]);
    const measured = await open();
    expect(await measured.editor.addShape("slot", { ...input, dimension: false })).toEqual({ ok: true });
    expect(dimensions(measured.now())).toEqual([]);
  });
});

describe("circle that touches two curves", () => {
  async function twoLines() {
    const s = await open();
    await s.editor.addShape("line", { a: { x: 0, y: 0 }, b: { x: 40, y: 0 } });
    await s.editor.addShape("line", { a: { x: 0, y: 0 }, b: { x: 0, y: 40 } });
    const [a, b] = s.now().lines.map((l) => l.id);
    return { s, targets: [a!, b!], near: [{ x: 20, y: 0 }, { x: 0, y: 20 }] };
  }

  it("sets its radius as a dimension by default, and none for a radius that was not typed", async () => {
    const typed = await twoLines();
    expect(await typed.s.editor.addShape("circle-tan", { targets: typed.targets, near: typed.near, radius: mm(5) })).toEqual({ ok: true });
    expect(kinds(typed.s.now())).toEqual(["radius"]);
    const measured = await twoLines();
    expect(await measured.s.editor.addShape("circle-tan", { targets: measured.targets, near: measured.near, radius: mm(5), dimension: false })).toEqual({ ok: true });
    expect(dimensions(measured.s.now())).toEqual([]);
    expect(measured.s.now().circles[0]!.radius).toBe(5);
  });
});

describe("the other shapes set a dimension only for a value that is given", () => {
  it("line, centre line, midpoint line, both rectangles, arc and ellipse without a value have none", async () => {
    const s = await openWith(mirrorLineSketch());
    await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 30, y: 5 } });
    await s.editor.addShape("centerline", { a: { x: 10, y: 10 }, b: { x: 30, y: 10 } });
    await s.editor.addShape("line-midpoint", { mid: { x: 50, y: 10 }, end: { x: 60, y: 10 } });
    await s.editor.addShape("rectangle-center", { center: { x: 50, y: 50 }, corner: { x: 60, y: 55 } });
    await s.editor.addShape("rectangle3p", { a: { x: 10, y: 60 }, b: { x: 20, y: 60 }, width: 5 });
    await s.editor.addShape("arc", { center: { x: 80, y: 0 }, start: { x: 90, y: 0 }, end: { x: 80, y: 10 } });
    await s.editor.addShape("ellipse", { center: { x: 80, y: 40 }, majorEnd: { x: 90, y: 40 }, minor: { radius: mm(4) } });
    expect(dimensions(s.now())).toEqual([]);
    // The same shapes with typed values set exactly those dimensions.
    await s.editor.addShape("ellipse", { center: { x: 80, y: -40 }, majorEnd: { x: 90, y: -40 }, minor: { radius: mm(4) }, dimensions: { major: mm(10), minor: mm(4) } });
    await s.editor.addShape("arc", { center: { x: 80, y: -80 }, start: { x: 90, y: -80 }, end: { x: 80, y: -70 }, radius: mm(10) });
    expect(kinds(s.now())).toEqual(["majorRadius", "minorRadius", "radius"]);
  });
});
