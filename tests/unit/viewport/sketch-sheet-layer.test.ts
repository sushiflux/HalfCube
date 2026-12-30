// The sketch layer of a drawing sheet against the layer of the 3D view looking straight onto the same plane at the same scale: what
// is hit and snapped to, where symbols, numbers and values go and what is drawn agree. Besides: only what changed is written, a
// large sketch stays quick, moving and zooming the paper, bringing elements into sight and the light colours on white paper.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { SketchView } from "../../../app/src/model/editors.ts";
import type { SheetPlacement, Size } from "../../../app/src/screens/main/drawing/sheet-view.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { paperColour, themes } from "../../../app/src/theme/themes.ts";
import { DEFAULT_FOV_Y, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import { frameOfView, makeProjector, viewLookingOnto, worldToSketch } from "../../../app/src/viewport/sketch/frame.ts";
import { sheetSketchStyle, sheetSketchVars } from "../../../app/src/viewport/sketch/sheet-look.ts";
import { focusedPlacement, makeSheetProjector, onPaper, type OnPaper } from "../../../app/src/viewport/sketch/sheet-projector.ts";
import { SvgSketchLayer } from "../../../app/src/viewport/sketch/svg-sketch-layer.ts";
import { ThreeSketchLayer, type SketchHost } from "../../../app/src/viewport/sketch/three-sketch-layer.ts";
import type { SketchLayer, SketchLayerOptions, SketchPreview } from "../../../app/src/viewport/sketch/types.ts";
import { FakeDocument, type FakeElement } from "../../fixtures/drawing/fake-svg.ts";
import { rectangleView } from "./sketch-fixtures.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 900, height: 600 };
const table: Size = { width: lens.width, height: lens.height };
const paper: Size = { width: 297, height: 210 };
const options: SketchLayerOptions = { highlight: "band", colour: "green", showConstraints: true, showDimensions: true };

/** A rectangle with a circle, an arc, a construction line, a centre line and dimensions of several kinds, one of them in conflict. */
function sketch(): SketchView {
  const v = rectangleView({ x0: 10, y0: 10, x1: 70, y1: 50 });
  const point = (id: string, x: number, y: number) => ({ id, x, y, state: "under" as const });
  v.points = [...v.points, point("p5", 30, 30), point("p6", 90, 20), point("p7", 100, 20), point("p8", 90, 30), point("p9", 0, 60), point("p10", 80, 60)];
  v.lines = [
    ...v.lines,
    { id: "l5", p1: "p9", p2: "p10", construction: true, state: "under" },
    { id: "l6", p1: "p5", p2: "p8", construction: true, role: "centerline", state: "full" },
  ];
  v.circles = [{ id: "c1", center: "p5", radius: 9, construction: false, state: "over" }];
  v.profiles = []; // a sheet is never asked for regions
  v.arcs = [{ id: "r1", center: "p6", start: "p7", end: "p8", construction: false, state: "under" }];
  v.constraints = [
    { id: "g1", kind: "horizontal", refs: ["l1"], state: "ok" },
    { id: "g2", kind: "vertical", refs: ["l2"], state: "ok" },
    { id: "g3", kind: "perpendicular", refs: ["l1", "l2"], state: "ok" },
    { id: "g4", kind: "parallel", refs: ["l2", "l4"], state: "ok" },
  ];
  v.dimensions = [
    ...v.dimensions,
    { id: "d3", kind: "diameter", refs: ["c1"], value: { value: 18, unit: "mm" }, driving: true, label: { x: 52, y: 36 }, state: "conflicting" },
    { id: "d4", kind: "radius", refs: ["r1"], value: { value: 10, unit: "mm" }, driving: false, label: { x: 106, y: 34 }, state: "ok" },
    { id: "d5", kind: "angle", refs: ["l1", "l5"], value: { value: 10, unit: "deg" }, driving: true, label: { x: 40, y: 72 }, state: "ok" },
  ];
  return v;
}

const preview: SketchPreview = {
  lines: [{ a: [5, 5], b: [55, 25] }, { a: [5, 8], b: [55, 28], construction: true }, { a: [5, 11], b: [55, 31], centerline: true }],
  circles: [{ c: [60, 30], r: 12 }],
  arcs: [{ c: [20, 40], r: 8, start: 0, end: 2 }],
  points: [[5, 5]],
  marks: [{ at: [40, 10], active: true }, { at: [55, 10], active: false }],
  hints: [{ kind: "horizontal", at: [55, 25] }, { kind: "tangent", at: [20, 48] }],
  guides: [{ a: [0, 25], b: [55, 25] }],
  extensions: [{ a: [66, 50], b: [70, 50] }],
  dimensionGuides: [{ a: [0, -2], b: [80, -2] }],
  removing: { lines: [{ a: [10, 50], b: [30, 50] }] },
  dimension: { kind: "distance", refs: ["l5"], label: [40, 80] },
  live: [
    { id: "length", tone: "active", dim: { shape: "linear", a: [5, 5], b: [55, 25], n: [0, -1], offsetPx: 30 } },
    { id: "angle", tone: "quiet", dim: { shape: "angle", vertex: [5, 5], start: 0, sweep: 0.4, radiusPx: 40, reach: [50, 50] } },
    { id: "diameter", tone: "invalid", dim: { shape: "diameter", c: [60, 30], r: 12, dir: [1, 1] } },
  ],
};

function threeLayer(view: ViewState): ThreeSketchLayer {
  const host: SketchHost = {
    group: new THREE.Group(),
    getView: () => view,
    getLens: () => lens,
    getStyle: () => ({ ...styleFromTheme("praezision", "light"), background: paperColour }),
    requestRender: () => {},
    moveTo: () => {},
    setGridFrame: () => {},
  };
  return new ThreeSketchLayer(host);
}

interface Sheet {
  layer: SvgSketchLayer;
  root: FakeElement;
  document: FakeDocument;
  /** Where the paper lies; a test moves it and tells the layer. */
  state: { place: SheetPlacement; moved: (SheetPlacement | null)[] };
  frames: () => number;
  draw: () => void;
}

function sheetLayer(place: SheetPlacement, at: OnPaper, size: Size = table): Sheet {
  const document = new FakeDocument();
  const element = document.createElementNS("", "svg");
  const state = { place, moved: [] as (SheetPlacement | null)[] };
  let pending: (() => void)[] = [];
  let frames = 0;
  const layer = new SvgSketchLayer({
    element: element as unknown as SVGElement,
    getPlacement: () => state.place,
    getAt: () => at,
    getTable: () => size,
    getPaper: () => paper,
    getStyle: () => sheetSketchStyle("praezision"),
    moveTo: (next) => state.moved.push(next),
    requestFrame: (draw) => {
      frames++;
      pending.push(draw);
    },
  });
  const draw = () => {
    const now = pending;
    pending = [];
    for (const f of now) f();
  };
  return { layer, root: element, document, state, frames: () => frames, draw };
}

/** The camera looking straight onto the plane, and a sheet that shows the sketch at the same place in the same size (at half scale on paper). */
function both(view: SketchView, distance: number) {
  const frame = frameOfView(view);
  const camera = viewLookingOnto(frame, { target: [40, 30, 0], azimuth: 0, elevation: 0, distance, projection: "orthographic" }, [40, 30, 0]);
  const projector = makeProjector(camera, lens, frame);
  const k = 2 * projector.pxPerMm, origin = projector.toScreen(0, 0)!;
  const three = threeLayer(camera);
  const sheet = sheetLayer({ k, x: 50, y: -30 }, { x: (origin.x - 50) / k, y: (origin.y + 30) / k, factor: 0.5 });
  return { three, sheet, projector, frame };
}

const rounded = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_key, v: unknown) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 + 0 : v)));

type Segment = [number, number, number, number];

/** The straight pieces of a path made of M and L, moved to the pixels of the table. */
function pathSegments(sheet: Sheet, part: string): Segment[] {
  const [tx, ty] = /translate\((\S+) (\S+)\)/.exec(sheet.root.children[0]!.getAttribute("transform")!)!.slice(1).map(Number) as [number, number];
  const out: Segment[] = [];
  for (const node of sheet.root.part(part).children) {
    for (const run of node.getAttribute("d")!.split("M").filter((r) => r !== "")) {
      const points = run.replace("Z", "").split("L").map((p) => p.split(" ").map(Number) as [number, number]);
      if (run.endsWith("Z")) points.push(points[0]!);
      for (let i = 1; i < points.length; i++) out.push([points[i - 1]![0] + tx, points[i - 1]![1] + ty, points[i]![0] + tx, points[i]![1] + ty]);
    }
  }
  return out;
}

/** The segments of a line layer of the 3D view in the pixels of the view. */
function lineSegments(t: ReturnType<typeof both>, layer: unknown): Segment[] {
  const { buffers, group, segmentCount } = layer as { buffers: { geometry: THREE.BufferGeometry }; group: THREE.Group; segmentCount: number };
  const start = buffers.geometry.getAttribute("instanceStart"), end = buffers.geometry.getAttribute("instanceEnd");
  const screen = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => {
    const [u, v] = worldToSketch(t.frame, [a.getX(i) + group.position.x, a.getY(i) + group.position.y, a.getZ(i) + group.position.z]);
    return t.projector.toScreen(u, v)!;
  };
  return Array.from({ length: group.visible ? segmentCount : 0 }, (_, i) => {
    const a = screen(start, i), b = screen(end, i);
    return [a.x, a.y, b.x, b.y];
  });
}

/** Both sets of segments hold the same ones, to a twentieth of a pixel. */
function expectSameSegments(actual: Segment[], expected: Segment[], what: string): void {
  expect([what, actual.length]).toEqual([what, expected.length]);
  const left = [...actual];
  for (const e of expected) {
    const i = left.findIndex((a) => a.every((v, k) => Math.abs(v - e[k]!) < 0.05));
    expect([what, e, i < 0 ? "missing" : "there"]).toEqual([what, e, "there"]);
    left.splice(i, 1);
  }
}

describe.each([110, 190, 420])("the sheet layer and the 3D layer at the same place (zoom %i)", (distance) => {
  const view = sketch();
  const t = both(view, distance);
  const layers: SketchLayer[] = [t.three, t.sheet.layer];
  for (const layer of layers) {
    layer.setSketch(view, options);
    layer.setPreview(preview);
  }
  t.three.beforeRender();
  t.sheet.draw();

  it("maps both ways as the camera does", () => {
    expect(t.sheet.layer.pxPerMm() / t.three.pxPerMm()).toBeCloseTo(1, 9);
    for (const [u, v] of [[0, 0], [10, 50], [-33.3, 71.25]] as const) {
      expect(rounded(t.sheet.layer.toScreen(u, v))).toEqual(rounded(t.three.toScreen(u, v)));
      const s = t.three.toScreen(u, v);
      expect(t.sheet.layer.toSketch(s.x, s.y)).toEqual({ u: expect.closeTo(u, 6) as number, v: expect.closeTo(v, 6) as number });
    }
  });

  it("hits and snaps to the same", () => {
    const kinds = new Set<string>();
    let snapped = 0, compared = 0;
    for (let x = 3.37; x < lens.width; x += 6.13) {
      for (let y = 2.71; y < lens.height; y += 5.77) {
        // Beyond a corner of the rectangle both of its lines end in the nearest place: the noise of the numbers decides which is named.
        const { u, v } = t.three.toSketch(x, y)!;
        if ((u < 10 || u > 70) && (v < 10 || v > 50)) continue;
        const hit = t.three.pick(x, y);
        // The sheet has no axes: where the 3D view finds one there is nothing.
        expect(rounded(t.sheet.layer.pick(x, y))).toEqual(rounded(hit?.kind === "axis" ? null : hit));
        const fraction = t.three.snapFractions(x, y);
        expect(rounded(t.sheet.layer.snapFractions(x, y))).toEqual(rounded(fraction));
        expect(rounded(t.sheet.layer.snapCorner(x, y))).toEqual(rounded(t.three.snapCorner(x, y)));
        compared++;
        if (hit) kinds.add(hit.kind);
        if (fraction?.active) snapped++;
      }
    }
    // Zoomed far out the arc is so small that its points win everywhere.
    expect([...kinds]).toEqual(expect.arrayContaining(["point", "line", "circle", "dimension", "axis", ...(distance < 300 ? ["arc"] : [])]));
    expect(snapped).toBeGreaterThan(0);
    expect(compared).toBeGreaterThan(3_000);
  });

  it("puts symbols, numbers and live values at the same places", () => {
    expect(t.three.constraintAnchors().length).toBeGreaterThanOrEqual(4);
    expect(t.three.dimensionAnchors().length).toBeGreaterThanOrEqual(5);
    expect(t.three.liveAnchors().map((a) => a.id)).toEqual(["length", "angle", "diameter"]);
    expect(rounded(t.sheet.layer.constraintAnchors())).toEqual(rounded(t.three.constraintAnchors()));
    expect(rounded(t.sheet.layer.dimensionAnchors())).toEqual(rounded(t.three.dimensionAnchors()));
    expect(rounded(t.sheet.layer.liveAnchors())).toEqual(rounded(t.three.liveAnchors()));
  });

  it("draws the same preview, measuring lines and arrowheads", () => {
    const priv = t.three as unknown as Record<string, unknown> & { liveLines: Record<string, unknown>; liveArrows: Record<string, { mesh: THREE.Mesh }> };
    for (const [part, name] of [
      ["previewSolid", "previewSolid"], ["previewConstruction", "previewConstruction"], ["previewCentre", "previewCentre"], ["previewGuides", "previewGuides"],
      ["previewExtensions", "previewExtensions"], ["previewDimensionGuides", "previewDimensionGuides"], ["previewHints", "previewHints"], ["removeGap", "removeGap"],
      ["removeMark", "removeMark"], ["dimLines", "dimLines"], ["dimProblemLines", "dimProblemLines"],
    ] as const) {
      const expected = lineSegments(t, priv[name]);
      expect([part, expected.length > 0]).toEqual([part, true]);
      expectSameSegments(pathSegments(t.sheet, part), expected, part);
    }
    for (const tone of ["active", "quiet", "invalid"]) expectSameSegments(pathSegments(t.sheet, `live-${tone}`), lineSegments(t, priv.liveLines[tone]), tone);
    // Three corners per arrowhead.
    for (const [part, mesh] of [["dimArrows", priv.dimArrows], ["dimProblemArrows", priv.dimProblemArrows], ["previewArrows", priv.previewArrows], ["liveArrows-active", priv.liveArrows.active]] as const) {
      const corners = (mesh as { mesh: THREE.Mesh }).mesh.geometry.getAttribute("position").count;
      expect([part, pathSegments(t.sheet, part).length]).toEqual([part, corners]);
    }
  });

  it("draws curves, points and styles like the 3D view", () => {
    const [tx, ty] = /translate\((\S+) (\S+)\)/.exec(t.sheet.root.children[0]!.getAttribute("transform")!)!.slice(1).map(Number) as [number, number];
    const ppm = t.projector.pxPerMm;
    const all = t.sheet.root.all();
    const circle = t.sheet.root.part("curves-sketchOver").children[0]!;
    expect([Number(circle.getAttribute("cx")) + tx, Number(circle.getAttribute("cy")) + ty]).toEqual([expect.closeTo(t.three.toScreen(30, 30).x, 1) as number, expect.closeTo(t.three.toScreen(30, 30).y, 1) as number]);
    expect(Number(circle.getAttribute("r"))).toBeCloseTo(9 * ppm, 2);
    // The arc runs counter-clockwise from (100, 20) to (90, 30): the short way.
    const arc = t.sheet.root.part("curves-sketchUnder").children.find((e) => e.tag === "path")!.getAttribute("d")!;
    expect(arc).toMatch(/^M\S+ \S+A\S+ \S+ 0 0 0 \S+ \S+$/);
    const end = arc.split(" 0 0 0 ")[1]!.split(" ").map(Number) as [number, number];
    expect([end[0] + tx, end[1] + ty]).toEqual([expect.closeTo(t.three.toScreen(90, 30).x, 1) as number, expect.closeTo(t.three.toScreen(90, 30).y, 1) as number]);

    const priv = t.three as unknown as { curveLayers: Map<string, { style: { color: string; width: number; dash: number[] } }>; pointDiscs: { items: { u: number; v: number; color: string }[] }; pointRings: { items: { color: string }[] } };
    for (const [kind, layer] of priv.curveLayers) {
      const group = t.sheet.root.part(`curves-${kind}`);
      expect([kind, group.getAttribute("stroke"), Number(group.getAttribute("stroke-width")), group.getAttribute("stroke-dasharray")])
        .toEqual([kind, layer.style.color, layer.style.width, layer.style.dash.length ? layer.style.dash.join(" ") : "none"]);
    }
    const points = t.sheet.root.part("points").children;
    expect(points.map((p) => [p.getAttribute("fill"), p.getAttribute("stroke")])).toEqual(priv.pointDiscs.items.map((d, i) => [d.color, priv.pointRings.items[i]!.color]));
    // Nothing is filled but points, arrowheads and dots of the preview.
    expect(all.filter((e) => e.tag === "path" && e.getAttribute("fill") !== null)).toEqual([]);
  });
});

describe("the display checkboxes on a sheet", () => {
  it("leaves out what the 3D view leaves out: not drawn, not hit, named as hidden", () => {
    const view = sketch();
    const t = both(view, 190);
    const off = { ...options, showHelpers: false, showPoints: false, showDimensions: false, showConstraints: false };
    t.three.setSketch(view, off);
    t.sheet.layer.setSketch(view, off);
    t.sheet.draw();
    expect([...t.sheet.layer.hiddenIds()].sort()).toEqual([...t.three.hiddenIds()].sort());
    expect(t.sheet.root.part("curves-construction").children).toEqual([]);
    expect(t.sheet.root.part("curves-centre").children).toEqual([]);
    expect(t.sheet.root.part("points").children).toEqual([]);
    expect(t.sheet.root.part("dimLines").children).toEqual([]);
    expect(t.sheet.layer.dimensionAnchors()).toEqual([]);
    expect(t.sheet.layer.constraintAnchors()).toEqual([]);
    const corner = t.sheet.layer.toScreen(10, 10);
    expect(t.sheet.layer.pick(corner.x, corner.y)?.kind).toBe(t.three.pick(corner.x, corner.y)?.kind);
    expect(t.sheet.layer.pick(corner.x, corner.y)?.kind).not.toBe("point");
  });
});

const place: SheetPlacement = { k: 3, x: 40, y: 20 };

describe("the origin on a sheet", () => {
  it("is a small cross that can be hit, without axes to see or to hit", () => {
    const sheet = sheetLayer(place, onPaper(paper));
    sheet.layer.setSketch(sketch(), options);
    sheet.draw();
    const at = sheet.layer.toScreen(0, 0), along = sheet.layer.toScreen(200, 0), up = sheet.layer.toScreen(0, 150);
    expect(sheet.layer.pick(at.x, at.y)).toEqual({ kind: "origin" });
    expect([sheet.layer.pick(along.x, along.y), sheet.layer.pick(up.x, up.y)]).toEqual([null, null]);
    expect(sheet.root.part("origin").children).toHaveLength(1);
  });
});

describe("the edges of the view a sketch lies on", () => {
  it("offer their corners, small, and not their ends, which no constraint can name", () => {
    const view = sketch();
    const point = (id: string, x: number, y: number) => ({ id, x, y });
    view.projected = {
      points: [point("@vertex:edge:r1:a", 100, 60), point("@vertex:edge:r1:b", 140, 60), point("@vertex:r2", 100, 60)],
      lines: [{ id: "@edge:r1", p1: "@vertex:edge:r1:a", p2: "@vertex:edge:r1:b" }],
      circles: [], arcs: [], ellipses: [], ellipseArcs: [], splines: [],
    };
    const sheet = sheetLayer(place, onPaper(paper));
    sheet.layer.setSketch(view, options);
    sheet.draw();
    const corner = sheet.layer.toScreen(100, 60), end = sheet.layer.toScreen(140, 60);
    expect(sheet.layer.pick(corner.x, corner.y)).toMatchObject({ kind: "point", id: "@vertex:r2" });
    expect(sheet.layer.pick(end.x, end.y)?.kind).not.toBe("point");
    const radii = sheet.root.part("points").children.map((e) => Number(e.getAttribute("r")));
    expect(radii).toHaveLength(view.points.length + 1);
    expect(radii[0]).toBeLessThan(radii[1]!);
  });
});

describe("hover, selection and redrawing", () => {
  const open = () => {
    const sheet = sheetLayer(place, onPaper(paper));
    sheet.layer.setSketch(sketch(), options);
    sheet.draw();
    sheet.document.writes = [];
    return sheet;
  };
  const written = (sheet: Sheet) => new Set(sheet.document.writes.map((w) => w.element.parent?.getAttribute("data-part") ?? "root"));

  it("lights up selection and hover, the related ones below the selection, and tells what is under the pointer", () => {
    const sheet = open();
    let notices = 0;
    sheet.layer.subscribe(() => notices++);
    sheet.layer.setSelection(["l1", "p5", "d1"]);
    sheet.layer.setRelated(["l1", "l2"]);
    sheet.layer.setHover({ kind: "circle", id: "c1", u: 0, v: 0 });
    sheet.draw();
    expect(sheet.layer.hoveredId()).toBe("c1");
    expect(notices).toBe(1);
    expect(sheet.root.part("haloSelected").children.map((e) => e.tag)).toEqual(["line", "path"]);
    expect(sheet.root.part("haloHover").children.map((e) => e.tag)).toEqual(["circle", "line"]);
    expect(sheet.root.part("haloPoints").children).toHaveLength(1);
    sheet.layer.setHover({ kind: "origin" });
    sheet.layer.setSelection([]);
    sheet.layer.setRelated([]);
    sheet.draw();
    expect(sheet.root.part("haloSelected").children).toEqual([]);
    expect(sheet.root.part("haloHover").children).toEqual([]);
    expect(sheet.root.part("haloPoints").children).toHaveLength(1);
  });

  it("writes only the highlight when the pointer moves, and nothing when nothing changes", () => {
    const sheet = open();
    sheet.layer.setHover({ kind: "line", id: "l1", u: 0, v: 0 });
    sheet.draw();
    expect(written(sheet)).toEqual(new Set(["haloHover"]));
    sheet.document.writes = [];
    const frames = sheet.frames();
    sheet.layer.setHover({ kind: "line", id: "l1", u: 5, v: 0 });
    sheet.layer.setSelection([]);
    sheet.layer.setRelated([]);
    sheet.layer.setPreview(null);
    expect(sheet.frames()).toBe(frames);
    sheet.layer.placementChanged();
    sheet.draw();
    expect(sheet.document.writes).toEqual([]);
  });

  it("moves one node when the paper is moved, and rewrites the geometry on a zoom", () => {
    const sheet = open();
    sheet.state.place = { ...place, x: place.x + 17, y: place.y - 9 };
    sheet.layer.placementChanged();
    sheet.draw();
    expect(written(sheet)).toEqual(new Set(["root"]));
    expect(sheet.document.writes.length).toBeLessThanOrEqual(5);
    expect(sheet.root.children[0]!.getAttribute("transform")).toBe(`translate(57 ${String(11 + paper.height * 3)})`);
    sheet.document.writes = [];
    sheet.state.place = { ...place, k: 6 };
    sheet.layer.placementChanged();
    sheet.draw();
    expect([...written(sheet)]).toEqual(expect.arrayContaining(["curves-sketchUnder", "points", "dimLines"]));
    const corner = sheet.layer.toScreen(10, 10);
    expect(corner).toEqual({ x: place.x + 60, y: place.y + (paper.height - 10) * 6 });
  });

  it("rewrites the curves of a dragged point only", () => {
    const sheet = open();
    const next = sketch();
    next.points = next.points.map((p) => (p.id === "p9" ? { ...p, x: 3, y: 66 } : p));
    sheet.layer.setSketch(next, options);
    sheet.draw();
    const curves = sheet.document.writes.filter((w) => w.element.parent?.getAttribute("data-part")?.startsWith("curves-"));
    // One construction line, its two numbers of the dragged end.
    expect(curves.map((w) => w.name).sort()).toEqual(["x1", "y1"]);
    expect(sheet.document.writes.filter((w) => w.element.parent?.getAttribute("data-part") === "points")).toHaveLength(2);
  });

  it("empties the drawing when the sketch closes and leaves nothing after dispose", () => {
    const sheet = open();
    sheet.layer.setSelection(["l1"]);
    sheet.layer.setSketch(null, options);
    sheet.draw();
    expect(sheet.root.all().filter((e) => e.parent?.getAttribute("data-part"))).toEqual([]);
    expect(sheet.layer.pick(100, 100)).toBeNull();
    expect(sheet.layer.toSketch(1, 1)).toBeNull();
    expect(sheet.layer.toScreen(1, 1)).toEqual({ x: Number.NaN, y: Number.NaN });
    expect(sheet.layer.constraintAnchors()).toEqual([]);
    sheet.layer.setSketch(sketch(), options);
    sheet.draw();
    expect(sheet.root.part("curves-sketchUnder").children.length).toBeGreaterThan(0);
    sheet.layer.dispose();
    expect(sheet.root.children).toEqual([]);
  });
});

describe("a full circle given as an arc", () => {
  it("is drawn in two halves", () => {
    const sheet = sheetLayer(place, onPaper(paper));
    const view = sketch();
    view.arcs = [{ id: "r1", center: "p6", start: "p7", end: "p7", construction: false, state: "under" }];
    view.dimensions = [];
    sheet.layer.setSketch(view, options);
    sheet.draw();
    const d = sheet.root.part("curves-sketchUnder").children.find((e) => e.tag === "path")!.getAttribute("d")!;
    expect(d.split("A")).toHaveLength(3);
  });
});

describe("bringing elements into sight", () => {
  const at = onPaper(paper);
  const share = (p: SheetPlacement, mm: number) => (p.k * mm) / table.width;

  it("centres them and changes the zoom only when they do not fit or are tiny", () => {
    const middle = (p: SheetPlacement, u: number, v: number) => makeSheetProjector(p, at).toScreen(u, v);
    const kept = focusedPlacement(place, at, { min: [20, 20], max: [80, 60] }, table, paper);
    expect(kept.k).toBe(place.k);
    expect(middle(kept, 50, 40)).toEqual({ x: 450, y: 300 });
    const out = focusedPlacement({ k: 9, x: 0, y: 0 }, at, { min: [0, 0], max: [150, 40] }, table, paper);
    expect(share(out, 150)).toBeCloseTo(0.8, 9);
    const inwards = focusedPlacement(place, at, { min: [10, 10], max: [14, 12] }, table, paper);
    expect(inwards.k).toBeGreaterThan(place.k);
    expect(share(inwards, 4)).toBeLessThan(0.5);
    // A single point has no size: the zoom stays.
    expect(focusedPlacement(place, at, { min: [5, 5], max: [5, 5] }, table, paper).k).toBe(place.k);
  });

  it("asks the sheet view to move, and for the whole sheet to look at the sketch", () => {
    const sheet = sheetLayer(place, at);
    expect(sheet.layer.focusOn(["l1"])).toBe(false);
    sheet.layer.setSketch(sketch(), options);
    expect(sheet.layer.focusOn(["nothing"])).toBe(false);
    expect(sheet.layer.focusOn(["l1", "p5"])).toBe(true);
    sheet.layer.alignToSketch(false);
    expect(sheet.state.moved).toEqual([focusedPlacement(place, at, { min: [10, 10], max: [70, 30] }, table, paper), null]);
  });
});

describe("the look of a sketch on white paper", () => {
  it.each(themes.map((theme) => theme.key))("takes the light colours of %s, each readable on white", (key) => {
    const style = sheetSketchStyle(key);
    expect(style.background).toBe(paperColour);
    expect(style.lines).toEqual(styleFromTheme(key, "light").lines);
    for (const kind of ["sketchUnder", "sketchFull", "sketchOver", "construction", "centre", "projected", "dimLine", "selection", "hover"] as const) {
      expect([kind, contrastRatio(style.lines[kind].color, paperColour) >= 3]).toEqual([kind, true]);
    }
    expect(contrastRatio(style.sketch.fullBlue, paperColour)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(style.sketch.preview, paperColour)).toBeGreaterThanOrEqual(3);
  });

  it("keeps the user's line styles of the light look, and gives the HTML on the paper the same values", () => {
    const overrides = { sketchUnder: { c: "#7a00aa", w: 3 } };
    expect(sheetSketchStyle("praezision", overrides).lines.sketchUnder).toMatchObject({ color: "#7a00aa", width: 3 });
    const vars = sheetSketchVars("praezision", overrides) as Record<string, string>;
    expect(vars["--c-sketch-under"]).toBe("#7a00aa");
    expect(vars["--w-sketch-under"]).toBe("3");
    expect(vars["--c-viewport"]).toBe(paperColour);
    expect(vars.colorScheme).toBe("light");
  });
});

/** A closed chain of 200 points and 200 lines (the most a sketch on a sheet can hold), with constraints and dimensions. */
function large(shift = 0): SketchView {
  const v = rectangleView();
  const count = 200;
  v.points = Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2, r = i % 2 === 0 ? 70 : 60;
    return { id: `p${i + 1}`, x: 150 + r * Math.cos(a) + (i === 0 ? shift : 0), y: 100 + r * Math.sin(a), state: "under" as const };
  });
  v.lines = v.points.map((p, i) => ({ id: `l${i + 1}`, p1: p.id, p2: `p${((i + 1) % count) + 1}`, construction: false, state: "under" as const }));
  v.constraints = v.lines.slice(0, 150).map((l, i) => ({ id: `g${i + 1}`, kind: "horizontal" as const, refs: [l.id], state: "ok" as const }));
  v.dimensions = v.lines.slice(0, 50).map((l, i) => ({ id: `d${i + 1}`, kind: "distance" as const, refs: [l.id], value: { value: 12, unit: "mm" as const }, driving: true, label: { x: 150, y: 100 + i }, state: "ok" as const }));
  return v;
}

describe("400 elements", () => {
  it("hovers and drags within a few milliseconds", () => {
    const sheet = sheetLayer({ k: 4, x: -150, y: -100 }, onPaper(paper), { width: 1600, height: 900 });
    sheet.layer.setSketch(large(), options);
    sheet.draw();
    sheet.layer.constraintAnchors();

    const median = (run: (i: number) => void): number => {
      const times: number[] = [];
      for (let i = 0; i < 40; i++) {
        const start = performance.now();
        run(i);
        times.push(performance.now() - start);
      }
      return times.sort((a, b) => a - b)[20]!;
    };
    // What one move of the pointer does: hit, snap points, hover, drawing, and the overlay asking for its places.
    const hover = median((i) => {
      const s = sheet.layer.toScreen(150 + 65 * Math.cos(i / 6), 100 + 65 * Math.sin(i / 6));
      const hit = sheet.layer.pick(s.x, s.y);
      sheet.layer.snapFractions(s.x, s.y);
      sheet.layer.setHover(hit);
      sheet.draw();
      sheet.layer.dimensionAnchors();
      sheet.layer.constraintAnchors();
    });
    // What one step of a drag does: a new view, drawing, and the overlay again (the symbols are placed anew).
    const drag = median((i) => {
      sheet.layer.setSketch(large(i % 7), options);
      sheet.draw();
      sheet.layer.dimensionAnchors();
      sheet.layer.constraintAnchors();
    });
    console.log(`400 elements, median of 40: hover ${hover.toFixed(2)} ms, drag step ${drag.toFixed(2)} ms (without the browser's own painting)`);
    // Wide limits: they catch a change of kind (something quadratic), not the speed of the machine.
    expect(hover).toBeLessThan(30);
    expect(drag).toBeLessThan(80);
  });
});
