// An elliptical arc in the groups of copies: mirrored, patterned, laid again, counted for a pattern and listed with the curves of
// a sketch, like an ellipse (model/sketch-relations.ts, model/pattern-values.ts, document/sketch-elements.ts). The engine is a stand-in that
// solves where the sketch is; only the structure and the places of the copies are looked at.
import { describe, expect, it } from "vitest";
import { copyGroups, copyableSources, curveOf, layPatternCopies, ownMirrorImage, sourcePoints } from "../../../app/src/model/sketch-relations.ts";
import { copiedValues, copiedValuesPerPlace, patternRoom } from "../../../app/src/model/pattern-values.ts";
import { COPIED_VALUES_ELLIPSE_ARC, MAX_PATTERN_COPIED_VALUES, MAX_PATTERN_INSTANCES } from "../../../app/src/engine/generated/protocol.ts";
import { curveElements, curvePoints } from "../../../app/src/document/sketch-elements.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import { mirrorLineSketch, mm, openWith, type Opened } from "./copy-fixture.ts";

/** The mirror line l9 on x = 0 and an elliptical arc on the right of it: centre (50, 0), axes 20 and 10, from (70, 0) to (50, 10). */
function withArc(): SketchData {
  const s = mirrorLineSketch();
  return {
    ...s,
    points: [
      ...s.points,
      { id: "pc", x: 50, y: 0 },
      { id: "pm", x: 70, y: 0 },
      { id: "pn", x: 50, y: 10 },
      { id: "ps", x: 50 + 20 * Math.cos(0.5), y: 10 * Math.sin(0.5) },
      { id: "pe", x: 50 + 20 * Math.cos(2), y: 10 * Math.sin(2) },
    ],
    ellipseArcs: [{ id: "u1", center: "pc", majorEnd: "pm", minorEnd: "pn", start: "ps", end: "pe", construction: false }],
  };
}

const pos = (sk: SketchData, id: string) => sk.points.find((p) => p.id === id)!;

describe("the elliptical arc is a curve of its own list", () => {
  it("is listed with the curves, with its five points in the order centre, major end, minor end, start, end", () => {
    const sk = withArc();
    expect(curveElements(sk).find((c) => c.id === "u1")).toEqual({ kind: "ellipseArc", list: "ellipseArcs", id: "u1", points: ["pc", "pm", "pn", "ps", "pe"], construction: false });
    expect(curvePoints.ellipseArcs(sk.ellipseArcs![0]!)).toEqual(["pc", "pm", "pn", "ps", "pe"]);
    expect(curveOf(sk, "u1")).toMatchObject({ list: "ellipseArcs" });
    expect([...sourcePoints(sk, ["u1"])].sort()).toEqual(["pc", "pe", "pm", "pn", "ps"]);
  });

  it("is a source on its own: the points it is made of are left out when it is listed with them", () => {
    expect(copyableSources(withArc(), ["u1", "pc", "ps", "p8"])).toEqual(["u1", "p8"]);
  });
});

describe("what a pattern of an elliptical arc copies", () => {
  it("five points with two coordinates and five values more: 15 for a place", () => {
    expect(COPIED_VALUES_ELLIPSE_ARC).toBe(5);
    expect(copiedValuesPerPlace(withArc(), ["u1"])).toBe(2 * 5 + 5);
  });

  it("counts for the room of a pattern like any source", () => {
    const sk = withArc();
    expect(patternRoom(sk, ["u1"])).toEqual({ perPlace: 15, maxPlaces: Math.min(MAX_PATTERN_INSTANCES, 1 + Math.floor(MAX_PATTERN_COPIED_VALUES / 15)) });
    const patterned: SketchData = {
      ...sk,
      patterns: [{ id: "m1", kind: "rectangular", sources: ["u1"], count1: 5, spacing1: mm(10), instances: [1, 2, 3, 4].map((i) => ({ index: [i, 0], copies: [] })) }],
    };
    expect(copiedValues(patterned)).toBe(4 * 15);
  });
});

describe("mirroring an elliptical arc", () => {
  async function mirrored(): Promise<{ s: Opened; copy: NonNullable<SketchData["ellipseArcs"]>[number] }> {
    const s = await openWith(withArc());
    expect(await s.editor.addShape("mirror", { sources: ["u1"], axis: "l9" })).toEqual({ ok: true });
    const copy = s.now().ellipseArcs!.find((u) => u.id !== "u1")!;
    return { s, copy };
  }

  it("makes an elliptical arc at the image: its centre and axes mirrored, and it runs from the image of the end to the image of the start", async () => {
    const { s, copy } = await mirrored();
    const sk = s.now();
    expect(copy.id).toMatch(/^u\d+$/);
    expect([pos(sk, copy.center).x, pos(sk, copy.center).y]).toEqual([-50, 0]);
    expect([pos(sk, copy.majorEnd).x, pos(sk, copy.majorEnd).y]).toEqual([-70, 0]);
    // The minor end is a quarter turn counter-clockwise from the major end: below the centre.
    const minor = pos(sk, copy.minorEnd);
    expect([minor.x, minor.y]).toEqual([-50, -10]);
    const end = pos(sk, "pe");
    const start = pos(sk, "ps");
    expect(pos(sk, copy.start).x).toBeCloseTo(-end.x, 9);
    expect(pos(sk, copy.start).y).toBeCloseTo(end.y, 9);
    expect(pos(sk, copy.end).x).toBeCloseTo(-start.x, 9);
    expect(pos(sk, copy.end).y).toBeCloseTo(start.y, 9);
    expect(new Set([copy.center, copy.majorEnd, copy.minorEnd, copy.start, copy.end]).size).toBe(5);
  });

  it("ties it to its source with the symmetric constraint and puts both in one step of the mirror", async () => {
    const { s, copy } = await mirrored();
    const sk = s.now();
    expect(sk.constraints.some((c) => c.kind === "symmetric" && c.refs[0] === "u1" && c.refs[1] === copy.id && c.refs[2] === "l9")).toBe(true);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "mirror", number: 1 });
    expect(sk.steps!.at(-1)!.members).toContain(copy.id);
    expect(copyGroups(sk)).toEqual([["u1", copy.id]]);
  });

  it("makes no copy of an arc that lies on its own mirror image: the axis along the mirror line and start and end swapped", () => {
    const sk: SketchData = {
      points: [
        { id: "pc", x: 0, y: 0 },
        { id: "pm", x: 20, y: 0 },
        { id: "pn", x: 0, y: 10 },
        { id: "ps", x: 14, y: -7 },
        { id: "pe", x: 14, y: 7 },
      ],
      lines: [],
      circles: [],
      ellipseArcs: [{ id: "u1", center: "pc", majorEnd: "pm", minorEnd: "pn", start: "ps", end: "pe", construction: false }],
      constraints: [],
    };
    const curve = curveOf(sk, "u1")!;
    const posOf = (id: string): [number, number] => [pos(sk, id).x, pos(sk, id).y];
    // Mirrored at the x axis: the arc from (14, -7) to (14, 7) is its own image (the start and the end swap).
    expect(ownMirrorImage(sk, curve, { kind: "mirror", a: [0, 0], b: [1, 0] }, posOf)).toBe(true);
    // Mirrored at the y axis the centre is not on the line... it is, but the major end goes to the other end of the axis and the ends do not swap.
    expect(ownMirrorImage(sk, curve, { kind: "mirror", a: [0, 0], b: [0, 1] }, posOf)).toBe(false);
  });

  it("when the whole ellipse lies on its own image but the arc does not, the copy keeps the centre, the major end and the minor end", async () => {
    // The arc is the upper half of the ellipse around (0, 0), the mirror line is the x axis: the copy is the lower half of the same ellipse.
    const sk: SketchData = {
      points: [
        { id: "p8", x: -100, y: 0 },
        { id: "p9", x: 100, y: 0 },
        { id: "pc", x: 0, y: 0 },
        { id: "pm", x: 20, y: 0 },
        { id: "pn", x: 0, y: 10 },
        { id: "ps", x: 20, y: 0.001 },
        { id: "pe", x: -20, y: 0.001 },
      ],
      lines: [{ id: "l9", p1: "p8", p2: "p9", construction: false }],
      circles: [],
      ellipseArcs: [{ id: "u1", center: "pc", majorEnd: "pm", minorEnd: "pn", start: "ps", end: "pe", construction: false }],
      constraints: [],
    };
    const s = await openWith(sk);
    expect(await s.editor.addShape("mirror", { sources: ["u1"], axis: "l9" })).toEqual({ ok: true });
    const copy = s.now().ellipseArcs!.find((u) => u.id !== "u1")!;
    expect([copy.center, copy.majorEnd, copy.minorEnd]).toEqual(["pc", "pm", "pn"]);
    // Start and end are the images of the end and the start, as new points.
    expect(copy.start).not.toBe("pe");
    expect(copy.end).not.toBe("ps");
  });
});

describe("a pattern of an elliptical arc", () => {
  async function patterned(): Promise<{ s: Opened; sk: SketchData }> {
    const s = await openWith(withArc());
    expect(await s.editor.addShape("pattern", { kind: "rectangular", sources: ["u1"], count1: 3, spacing1: mm(15), direction1: { value: 90, unit: "deg" } })).toEqual({ ok: true });
    return { s, sk: s.now() };
  }

  it("makes one elliptical arc per place with its own five points, tied to the source by the pattern", async () => {
    const { sk } = await patterned();
    expect(sk.ellipseArcs).toHaveLength(3);
    const pattern = sk.patterns![0]!;
    expect(pattern.sources).toEqual(["u1"]);
    expect(pattern.instances.map((i) => i.copies.length)).toEqual([1, 1]);
    const copies = pattern.instances.map((i) => sk.ellipseArcs!.find((u) => u.id === i.copies[0])!);
    copies.forEach((copy, k) => {
      const source = sk.ellipseArcs![0]!;
      // Every point of the copy lies at its source point plus the spacing of the place.
      for (const key of ["center", "majorEnd", "minorEnd", "start", "end"] as const) {
        expect(pos(sk, copy[key]).x).toBeCloseTo(pos(sk, source[key]).x, 9);
        expect(pos(sk, copy[key]).y).toBeCloseTo(pos(sk, source[key]).y + 15 * (k + 1), 9);
      }
    });
    expect(copyGroups(sk)).toEqual([sk.ellipseArcs!.map((u) => u.id)]);
  });

  it("is laid again where the pattern's numbers put it: a changed spacing moves the copies and not the source", async () => {
    const { sk } = await patterned();
    const longer: SketchData = { ...sk, patterns: [{ ...sk.patterns![0]!, spacing1: mm(25) }] };
    const laid = layPatternCopies(longer);
    const source = sk.ellipseArcs![0]!;
    const first = laid.ellipseArcs!.find((u) => u.id === sk.patterns![0]!.instances[0]!.copies[0])!;
    expect(pos(laid, first.minorEnd).y).toBeCloseTo(pos(laid, source.minorEnd).y + 25, 9);
    expect(pos(laid, source.minorEnd)).toEqual(pos(sk, source.minorEnd));
  });

  it("has room for the most places of a pattern (15 values a place stay within the copied values of a sketch); one more is refused", async () => {
    const s = await openWith(withArc());
    expect(15 * (MAX_PATTERN_INSTANCES - 1)).toBeLessThan(MAX_PATTERN_COPIED_VALUES);
    const outcome = await s.editor.addShape("pattern", { kind: "rectangular", sources: ["u1"], count1: MAX_PATTERN_INSTANCES + 1, spacing1: mm(1), direction1: { value: 0, unit: "deg" } });
    expect(outcome).toMatchObject({ ok: false, reason: "invalid" });
    expect(s.now().patterns).toBeUndefined();
  });

  it("deleting the source ellipse arc takes its pattern", async () => {
    const { s } = await patterned();
    expect(await s.editor.remove(["u1"])).toEqual({ ok: true });
    expect(s.now().patterns).toBeUndefined();
  });

  it("deleting a copy suppresses its place, like any copy", async () => {
    const { s, sk } = await patterned();
    const copy = sk.patterns![0]!.instances[0]!.copies[0]!;
    expect(await s.editor.remove([copy])).toEqual({ ok: true });
    const next = s.now();
    expect(next.patterns![0]!.instances[0]).toMatchObject({ suppressed: true, copies: [] });
    expect(next.ellipseArcs).toHaveLength(2);
  });
});
