// Angles and the thickness behind a clicked face: the four fields, what is refused, how an angle stands on paper and which face a thickness goes to.
import { describe, expect, it } from "vitest";
import type { DrawingAnchor, DrawingDimension } from "../../../app/src/document/types.ts";
import { crossingOf, degreesOf, fieldOf, sectorAt, type AngleLines } from "../../../app/src/drawing/angle.ts";
import { arcPlaceAt, drawAngle, paperView, touchPoint } from "../../../app/src/drawing/dimension.ts";
import { TEXT_HEIGHT } from "../../../app/src/drawing/paper.ts";
import { readDimension } from "../../../app/src/drawing/state.ts";
import { dimensionText } from "../../../app/src/drawing/text.ts";
import { measureAngle, measureDimension, thicknessFaces, thicknessPartner, toView, basisOf, type ThicknessFacts } from "../../../app/src/drawing/viewspace.ts";
import type { DrawingFactsResult, DrawingShape } from "../../../app/src/engine/generated/protocol.ts";

type V = readonly [number, number, number];
const v = ([x, y, z]: V) => ({ x, y, z });
const line = (start: V, end: V): DrawingShape => ({ kind: "line", start: v(start), end: v(end) });
const plane = (at: V, normal: V): DrawingShape => {
  const l = Math.hypot(...normal);
  return { kind: "plane", at: v(at), normal: v([normal[0] / l, normal[1] / l, normal[2] / l]) };
};

const angle = (a: DrawingShape, b: DrawingShape, sector = 0, view: "top" | "front" = "top") => {
  const found = measureAngle(view, a, b, sector);
  if (typeof found === "string" || found.geometry.kind !== "angle") throw new Error(`refused: ${JSON.stringify(found)}`);
  return { value: found.value, geometry: found.geometry };
};

// A corner at the origin: one edge along x, one rising at 30 degrees.
const bottom = line([0, 0, 5], [100, 0, 5]);
const rising = line([0, 0, 5], [86.60254037844386, 50, 5]);

describe("an angle between two straight lines of a view", () => {
  it("measures the four fields, opposite ones alike, the first between the two edges", () => {
    expect([0, 1, 2, 3].map((s) => +angle(bottom, rising, s).value.toFixed(6))).toEqual([30, 150, 30, 150]);
    expect([0, 1, 2, 3].map((s) => +angle(rising, bottom, s).value.toFixed(6))).toEqual([30, 150, 30, 150]);
    const { geometry } = angle(bottom, rising);
    expect(geometry.u).toBeCloseTo(0, 9);
    expect(geometry.v).toBeCloseTo(0, 9);
    expect(sectorAt(geometry, { u: 10, v: 2 })).toBe(0);
    expect(sectorAt(geometry, { u: -10, v: 2 })).toBe(1);
    expect(sectorAt(geometry, { u: -10, v: -2 })).toBe(2);
    expect(sectorAt(geometry, { u: 10, v: -2 })).toBe(3);
  });

  it("does not turn with the way an edge is stored", () => {
    const back = line([86.60254037844386, 50, 5], [0, 0, 5]);
    for (const sector of [0, 1, 2, 3]) {
      const a = angle(bottom, rising, sector), b = angle(bottom, back, sector);
      expect(b.value).toBeCloseTo(a.value, 9);
      expect(fieldOf(b.geometry, sector).from).toBeCloseTo(fieldOf(a.geometry, sector).from, 9);
    }
  });

  it("takes a flat face seen edge-on like an edge, and finds the crossing of lines that do not touch", () => {
    // The face on x = 80, and the face that leans by 30 degrees from the bottom through (10, 0).
    const upright = plane([80, 7, 3], [1, 0, 0]);
    const leaning = plane([10, 0, 0], [-0.5, Math.sqrt(3) / 2, 0]);
    const found = angle(upright, leaning);
    expect(found.geometry.u).toBeCloseTo(80, 9);
    expect(found.geometry.v).toBeCloseTo(70 * Math.tan(Math.PI / 6), 9);
    expect([0, 1].map((s) => +angle(upright, leaning, s).value.toFixed(6))).toEqual([120, 60]);
    expect(angle(upright, leaning, 0).value + angle(upright, leaning, 1).value).toBeCloseTo(180, 9);
  });

  it.each([
    ["an edge that leans out of the sheet", bottom, line([0, 0, 0], [10, 10, 10]), "notInSheet"],
    ["an edge that points at the eye", bottom, line([0, 0, 0], [0, 0, 10]), "notInSheet"],
    ["a face that leans", bottom, plane([0, 0, 0], [1, 0, 1]), "notInSheet"],
    ["a face that is seen flat", bottom, plane([0, 0, 0], [0, 0, 1]), "notInSheet"],
    ["a circle", bottom, { kind: "circle", center: v([0, 0, 0]), axis: v([0, 0, 1]), radius: 4 } satisfies DrawingShape, "notStraight"],
    ["a point", { kind: "point", at: v([1, 2, 3]) } satisfies DrawingShape, bottom, "notStraight"],
    ["two edges that run the same way", bottom, line([100, 20, 5], [0, 20, 5]), "parallel"],
    ["the same edge twice", bottom, bottom, "parallel"],
    ["an edge and the face it lies in", bottom, plane([0, 0, 5], [0, -1, 0]), "parallel"],
  ])("refuses %s", (_name, a, b, why) => {
    expect(measureAngle("top", a, b)).toBe(why);
    expect(measureDimension({ kind: "angle", a: at("a"), b: at("b") }, "top", a, b)).toBeNull();
  });

  it("is measured in no pictorial view", () => {
    expect(measureDimension({ kind: "angle", a: at("a"), b: at("b") }, "pictorial", bottom, rising)).toBeNull();
  });
});

const at = (edge: string): DrawingAnchor => ({ kind: "edge", at: { body: "b1" }, edge });
const dimension = (was: number, sector: number): DrawingDimension => ({ id: "z1", view: "z2", kind: "angle", a: at("a"), b: at("b"), place: { kind: "arc", radius: 20, sector }, was });
const bodies = [{ body: "b1", path: [], name: "Platte" }];
const ok = (shape: DrawingShape) => ({ state: "ok" as const, shape });

describe("the state and the words of an angle", () => {
  it("is compared with the value of its own field", () => {
    const answers = { a: ok(bottom), b: ok(rising) };
    expect(readDimension(dimension(30, 0), "top", bodies, answers)).toMatchObject({ state: "ok" });
    expect(readDimension(dimension(150, 1), "top", bodies, answers)).toMatchObject({ state: "ok" });
    expect(readDimension(dimension(30, 1), "top", bodies, answers)).toMatchObject({ state: "changed" });
    expect(readDimension(dimension(30.004, 0), "top", bodies, answers).state).toBe("ok");
    expect(readDimension(dimension(30.006, 0), "top", bodies, answers).state).toBe("changed");
  });

  it("is lost when it cannot be measured any more, and waits for what has not come", () => {
    expect(readDimension(dimension(30, 0), "top", bodies, { a: ok(bottom), b: { state: "lost" } })).toEqual({ state: "lost", value: 30 });
    expect(readDimension(dimension(30, 0), "top", bodies, { a: ok(bottom), b: ok(line([0, 9, 5], [9, 9, 5])) })).toEqual({ state: "lost", value: 30 });
    expect(readDimension(dimension(30, 0), "top", bodies, { a: ok(bottom) }).state).toBe("pending");
    expect(readDimension(dimension(30, 0), "top", bodies, { a: ok(bottom), b: { state: "notBuilt" } }).state).toBe("unknown");
  });

  it("writes degrees with at most two decimals and the decimal sign of the lengths", () => {
    const german = (mm: number) => String(mm).replace(".", ",");
    expect(dimensionText({ kind: "angle" }, 90, german)).toBe("90°");
    expect(dimensionText({ kind: "angle" }, 22.504, german)).toBe("22,5°");
    expect(dimensionText({ kind: "angle" }, 22.504, String)).toBe("22.5°");
    expect(dimensionText({ kind: "angle", after: "± 1°" }, 45.00000001, german)).toBe("45° ± 1°");
    expect(dimensionText({ kind: "angle" }, 26.56505118, german)).toBe("26,57°");
    expect(dimensionText({ kind: "thickness" }, 19, german)).toBe("t = 19");
  });
});

describe("an angle on paper", () => {
  const view = paperView({ minU: 0, minV: 0, maxU: 100, maxV: 60 }, 40, 50, 0.5);
  const lines: AngleLines = crossingOf({ through: { u: 0, v: 0 }, along: { u: 1, v: 0 }, ends: [{ u: 0, v: 0 }, { u: 40, v: 0 }] }, { through: { u: 0, v: 0 }, along: { u: 1, v: 1 }, ends: [{ u: 0, v: 0 }, { u: 10, v: 10 }] })!;
  const geometry = { kind: "angle" as const, sector: 0, ...lines };
  const centre = view.at(0, 0);
  const far = (p: { x: number; y: number }) => Math.hypot(p.x - centre.x, p.y - centre.y);

  it("is an arc from one line to the other with the number outside it", () => {
    const drawn = drawAngle(view, geometry, 15, "45°", 8, []);
    const arc = drawn.curves![0]!;
    if (arc.kind !== "arc") throw new Error("no arc");
    expect(far(arc.start)).toBeCloseTo(15, 9);
    expect(arc.start.y).toBeCloseTo(centre.y, 9);
    expect(arc.end.x - centre.x).toBeCloseTo(centre.y - arc.end.y, 9);
    expect(drawn.lines).toEqual([]);
    expect(drawn.arrows.map((a) => a.tip)).toEqual([arc.start, arc.end]);
    // Arrows inside point at the lines: the lower one downwards, the other one up.
    expect(drawn.arrows[0]!.direction.y).toBeGreaterThan(0.9);
    expect(drawn.arrows[1]!.direction.y).toBeLessThan(0);
    const box = drawn.textBox;
    const nearest = { x: Math.min(Math.max(centre.x, box.x), box.x + box.width), y: Math.min(Math.max(centre.y, box.y), box.y + box.height) };
    expect(far(nearest)).toBeGreaterThanOrEqual(16 - 1e-9);
    expect(box.height).toBeGreaterThan(TEXT_HEIGHT);
  });

  it("leads an extension line to the arc where the edge ends before it", () => {
    // Paper: the first edge is 20 long, the second 7.07.
    const near = drawAngle(view, geometry, 15, "45°", 8, []);
    expect(near.extensions.map((e) => e.map(far))).toEqual([[expect.closeTo(Math.hypot(5, 5) + 2, 6), expect.closeTo(17, 9)]]);
    expect(drawAngle(view, geometry, 30, "45°", 8, []).extensions).toHaveLength(2);
    expect(drawAngle(view, geometry, 6, "45°", 8, []).extensions).toEqual([]);
    // Across the crossing there is no edge at all.
    expect(drawAngle(view, { ...geometry, sector: 2 }, 15, "45°", 8, []).extensions).toHaveLength(2);
  });

  it("leads it from the lines of the view where a line of the angle is a face", () => {
    const faces = { ...geometry, legs: geometry.legs.map((leg) => ({ du: leg.du, dv: leg.dv })) as unknown as typeof geometry.legs };
    const along = (from: number, to: number) => [view.at(from, 0), view.at(to, 0)] as const;
    // The lower face is drawn between 40 and 60 from the crossing, on paper between 20 and 30; nothing tells anything of the other one.
    expect(drawAngle(view, faces, 15, "45°", 8, [along(40, 60)]).extensions.map((e) => e.map(far))).toEqual([[expect.closeTo(13, 9), expect.closeTo(18, 9)]]);
    expect(drawAngle(view, faces, 25, "45°", 8, [along(40, 60)]).extensions).toEqual([]);
    expect(drawAngle(view, faces, 35, "45°", 8, [along(40, 60)]).extensions.map((e) => e.map(far))).toEqual([[expect.closeTo(32, 9), expect.closeTo(37, 9)]]);
    expect(drawAngle(view, faces, 15, "45°", 8, []).extensions).toEqual([]);
  });

  it("runs a line on through the crossing where the face is drawn behind it", () => {
    const faces = { ...geometry, legs: geometry.legs.map((leg) => ({ du: leg.du, dv: leg.dv })) as unknown as typeof geometry.legs };
    const [line] = drawAngle(view, faces, 15, "45°", 8, [[view.at(-60, 0), view.at(-40, 0)]]).extensions;
    // From 2 mm before the nearer end of the face, 20 behind the crossing, to 2 mm beyond the arc.
    expect([line![0].x - centre.x, line![1].x - centre.x]).toEqual([expect.closeTo(-18, 9), expect.closeTo(17, 9)]);
  });

  it("puts the arrows outside a field too narrow for them", () => {
    const drawn = drawAngle(view, geometry, 5, "45°", 8, []);
    const arc = drawn.curves![0]!;
    if (arc.kind !== "arc") throw new Error("no arc");
    expect(drawn.arrows[0]!.direction.y).toBeLessThan(0);
    expect(arc.start.y).toBeGreaterThan(centre.y);
    for (const p of [arc.start, arc.end, ...drawn.arrows.map((a) => a.tip)]) expect(far(p)).toBeCloseTo(5, 9);
  });

  it("takes its place and field from the pointer", () => {
    expect(arcPlaceAt(view, geometry, { x: centre.x + 20, y: centre.y - 5 })).toEqual({ kind: "arc", radius: 20.6, sector: 0 });
    expect(arcPlaceAt(view, geometry, { x: centre.x - 20, y: centre.y - 5 }).sector).toBe(1);
    expect(arcPlaceAt(view, geometry, { x: centre.x, y: centre.y + 1 })).toEqual({ kind: "arc", radius: 5, sector: 3 });
    expect(touchPoint(view, geometry, { x: 7, y: -7 })).toEqual(centre);
    expect(degreesOf(lines, 3)).toBeCloseTo(135, 9);
  });
});

// ------------------------------------------------------------------------------------------------ thickness

const rectangle = (x0: number, y0: number, x1: number, y1: number, z: number) =>
  ([[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]] as const).map(([a, b, c, d], i) => ({ edge: `e${z}-${x0}-${i}`, shape: line([a, b, z], [c, d, z]) }));
const level = (z: number, faces: string[], edges: DrawingFactsResult["levels"][number]["edges"]) => ({ axis: "z" as const, at: z, faces, edges });
type Opening = ThicknessFacts["openings"][number];
/** A cut-out in the underside, on the level 0. */
const cut = (form: Opening["form"], x0: number, y0: number, x1: number, y1: number, depth?: number, more: Partial<Opening> = {}): Opening => ({
  face: "under", axis: "z", looks: "low", form, min: v([x0, y0, 0]), max: v([x1, y1, 0]), edges: form === "rectangle" ? rectangle(x0, y0, x1, y1, 0) : [], ...(depth === undefined ? {} : { depth }), ...more,
});
const hole = (x: number, y: number, radius: number, depth: number, more: Partial<Opening> = {}) => ({
  opening: cut("circle", x - radius, y - radius, x + radius, y + radius, depth, { radius, ...more }),
  round: { axis: "z" as const, center: v([x, y, 0]), length: depth, radius, inside: true, faces: ["wall"], edges: [] },
});

// A plate 100 x 60 x 19 with a pocket of 12 from below in its right half.
const pocket = cut("rectangle", 60, 10, 90, 50, 12);
const facts: ThicknessFacts = {
  min: v([0, 0, 0]),
  max: v([100, 60, 19]),
  complete: true,
  openings: [pocket],
  rounds: [],
  corners: [],
  unexplained: [],
  levels: [
    level(0, ["under"], [...rectangle(0, 0, 100, 60, 0), ...rectangle(60, 10, 90, 50, 0)]),
    level(12, ["pocket"], rectangle(60, 10, 90, 50, 12)),
    level(19, ["top"], rectangle(0, 0, 100, 60, 19)),
  ],
};
const down = (z: number) => plane([0, 0, z], [0, 0, -1]);
const shapes: Record<string, DrawingShape> = { under: down(0), pocket: down(12), second: down(12), floor: down(10), other: down(10), leans: plane([0, 0, 5], [0, 1, -1]), top: plane([0, 0, 19], [0, 0, 1]) };
const shapeOf = (face: string) => shapes[face];
const spot = (x: number, y: number) => toView(basisOf("top"), v([x, y, 19]));
const behind = (change: Partial<ThicknessFacts>, x: number, y: number) => thicknessPartner("top", shapes.top!, { ...facts, ...change }, shapeOf, spot(x, y));

describe("the thickness behind a clicked face", () => {
  it("asks for the faces behind it, the nearest first, and for the sloped ones", () => {
    expect(thicknessFaces("top", shapes.top!, facts)).toEqual(["pocket", "under"]);
    expect(thicknessFaces("bottom", shapes.under!, facts)).toEqual(["pocket", "top"]);
    expect(thicknessFaces("top", shapes.top!, { ...facts, unexplained: [{ surface: "plane", count: 1, faces: ["leans"] }] })).toEqual(["pocket", "under", "leans"]);
    expect(thicknessFaces("front", shapes.top!, facts)).toEqual([]);
  });

  it("goes by what lies behind the clicked place", () => {
    expect(behind({}, 20, 30)).toEqual({ face: "under", value: 19 });
    expect(behind({}, 75, 30)).toEqual({ face: "pocket", value: 7 });
    const plain = { openings: [], levels: [level(0, ["under"], rectangle(0, 0, 100, 60, 0)), facts.levels[2]!] };
    expect(behind(plain, 20, 30)).toEqual({ face: "under", value: 19 });
    expect(thicknessPartner("bottom", shapes.under!, { ...facts, ...plain }, shapeOf, toView(basisOf("bottom"), v([20, 30, 0])))).toEqual({ face: "top", value: 19 });
  });

  it("goes to the floor of a blind hole from behind, or says that it cannot tell", () => {
    const one = hole(20, 30, 4, 10);
    const levels = [facts.levels[0]!, level(10, ["floor"], []), ...facts.levels.slice(1)];
    const drilled = { openings: [pocket, one.opening], rounds: [one.round], levels };
    expect(behind(drilled, 21, 31)).toEqual({ face: "floor", value: 9 });
    expect(behind(drilled, 30, 30)).toEqual({ face: "under", value: 19 });
    expect(behind(drilled, 75, 30)).toEqual({ face: "pocket", value: 7 });
    // A drill point leaves no flat floor.
    expect(behind({ ...drilled, levels: facts.levels }, 21, 31)).toBe("unclear");
    // Two holes of one depth: which floor belongs to which is not told, unless the engine names it.
    const two = hole(40, 30, 4, 10);
    const both = { openings: [pocket, one.opening, two.opening], rounds: [one.round, two.round], levels: [facts.levels[0]!, level(10, ["floor", "other"], []), ...facts.levels.slice(1)] };
    expect(behind(both, 21, 31)).toBe("unclear");
    expect(behind(both, 30, 30)).toEqual({ face: "under", value: 19 });
    expect(behind({ ...both, openings: [pocket, one.opening, { ...two.opening, floor: "other" }] }, 40, 30)).toEqual({ face: "other", value: 9 });
  });

  it("goes to the floor of the cut-out that holds the place", () => {
    const two = cut("rectangle", 10, 10, 30, 50, 12);
    const levels = [
      level(0, ["under"], [...rectangle(0, 0, 100, 60, 0), ...rectangle(60, 10, 90, 50, 0), ...rectangle(10, 10, 30, 50, 0)]),
      level(12, ["pocket", "second"], [...rectangle(60, 10, 90, 50, 12), ...rectangle(10, 10, 30, 50, 12)]),
      facts.levels[2]!,
    ];
    expect(behind({ openings: [pocket, two], levels }, 20, 30)).toBe("unclear");
    expect(behind({ openings: [pocket, two], levels }, 45, 30)).toEqual({ face: "under", value: 19 });
    expect(behind({ openings: [pocket, { ...two, floor: "second" }], levels }, 20, 30)).toEqual({ face: "second", value: 7 });
  });

  it("says so where it cannot tell", () => {
    expect(behind({ complete: false }, 20, 30)).toBe("unclear");
    expect(behind({ openings: [cut("other", 10, 10, 30, 50, 12)] }, 20, 30)).toBe("unclear");
    // A through cut-out behind the place: there is nothing to go to.
    expect(behind({ openings: [cut("rectangle", 10, 10, 30, 50)] }, 20, 30)).toBe("unclear");
    // A groove from behind: the outline of the underside leaves the place out.
    expect(behind({ openings: [], levels: [level(0, ["under"], rectangle(30, 0, 100, 60, 0)), facts.levels[2]!] }, 20, 30)).toBe("unclear");
    // A round plate closes no outline; that is trusted while nothing sloped could lie behind.
    const disc = { openings: [], levels: [level(0, ["under"], []), facts.levels[2]!] };
    expect(behind(disc, 20, 30)).toEqual({ face: "under", value: 19 });
    expect(behind({ ...disc, unexplained: [{ surface: "plane", count: 1, faces: ["leans"] }] }, 20, 30)).toBe("unclear");
    expect(behind({ ...disc, unexplained: [{ surface: "cone", count: 1, faces: ["tip"] }] }, 20, 30)).toBe("unclear");
    expect(behind({ levels: [facts.levels[2]!] }, 20, 30)).toBe("noOpposite");
    expect(thicknessPartner("front", shapes.top!, facts, shapeOf, spot(20, 30))).toBe("notFlat");
    expect(thicknessPartner("top", plane([0, 0, 0], [1, 0, 1]), facts, shapeOf, spot(20, 30))).toBe("notFlat");
  });

  it("gives what a thickness dimension then measures", () => {
    const anchor = (face: string): DrawingAnchor => ({ kind: "face", at: { body: "b1" }, face });
    expect(measureDimension({ kind: "thickness", a: anchor("top"), b: anchor("pocket") }, "top", shapes.top!, shapes.pocket)?.value).toBe(7);
  });
});
