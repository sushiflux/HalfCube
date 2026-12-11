import { describe, expect, it } from "vitest";
import { boxBody } from "../../../app/src/dev/viewport-sample.ts";
import { DEFAULT_FOV_Y, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { bodyEdgeSegments, buildFaceIndex, buildSegments } from "../../../app/src/viewport/geometry.ts";
import { boundsOfPositions, type Vec3 } from "../../../app/src/viewport/math.ts";
import { lassoRegion, paintRegion, rectRegion, type Region } from "../../../app/src/viewport/region-select.ts";
import { selectInScene, type SceneBody, type SelectScene } from "../../../app/src/viewport/region-targets.ts";
import { cutBody, cutSegments, cutTolerance, outlineOf, type CutPlane } from "../../../app/src/viewport/section-clip.ts";
import { ALL_SELECT_FILTERS, type SelectFilter } from "../../../app/src/viewport/select-model.ts";
import { refKey, type BodyData, type EntityRef, type Vec2 } from "../../../app/src/viewport/types.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 700 };
// Seen from the front, a little from the right and above, so every box shows three faces.
const view: ViewState = { target: [0, 0, 15], azimuth: 0.45, elevation: 0.4, distance: 520 };
const ortho: ViewState = { ...view, projection: "orthographic" };

const bodyOf = (data: BodyData, component: string | null): SceneBody => ({
  id: data.id,
  component,
  positions: data.positions,
  indices: data.indices,
  faces: buildFaceIndex(data.faceIds),
  edges: data.edges ? bodyEdgeSegments(data.edges) : null,
});
const sceneOf = (bodies: SceneBody[], v: ViewState = view, extra: Partial<SelectScene> = {}): SelectScene => ({ view: v, lens, bodies, sketches: [], linesSeeThrough: false, ...extra });

/** The screen box of a world box (all eight corners). */
function screenBox(v: ViewState, min: Vec3, max: Vec3): { x0: number; y0: number; x1: number; y1: number } {
  const pts: Vec2[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) {
    const s = worldToScreen(v, lens, [x, y, z])!;
    pts.push([s.x, s.y]);
  }
  return { x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) };
}
const frame = (b: { x0: number; y0: number; x1: number; y1: number }, pad: number, rtl = false): Region =>
  (rtl ? rectRegion([b.x1 + pad, b.y0 - pad], [b.x0 - pad, b.y1 + pad]) : rectRegion([b.x0 - pad, b.y0 - pad], [b.x1 + pad, b.y1 + pad]))!;
const only = (...keys: (keyof SelectFilter)[]): SelectFilter => ({ component: false, body: false, face: false, edge: false, vertex: false, sketch: false, ...Object.fromEntries(keys.map((k) => [k, true])) });
const keys = (refs: EntityRef[]): string[] => refs.map(refKey).sort();

// A small box close to the eye and a big one behind it; from this view the small one hides a part of the big one.
const FRONT_MIN: Vec3 = [-20, -80, 0];
const FRONT_MAX: Vec3 = [20, -50, 20];
const BACK_MIN: Vec3 = [-70, 10, -70];
const BACK_MAX: Vec3 = [70, 50, 45];
const front = boxBody("front", FRONT_MIN, FRONT_MAX);
const back = boxBody("back", BACK_MIN, BACK_MAX);

describe("a frame from left to right selects only what is entirely inside", () => {
  it("a body whose visible parts all lie inside the frame is selected, the one that reaches out is not", () => {
    const scene = sceneOf([bodyOf(front, null), bodyOf(back, null)]);
    const hits = selectInScene(scene, { region: frame(screenBox(view, FRONT_MIN, FRONT_MAX), 6), filter: only("body"), through: false });
    expect(keys(hits)).toEqual(["body:front"]);
  });

  it("a frame around both bodies selects both", () => {
    const scene = sceneOf([bodyOf(front, null), bodyOf(back, null)]);
    const all = screenBox(view, [-70, -80, -70], [70, 50, 45]);
    expect(keys(selectInScene(scene, { region: frame(all, 6), filter: only("body"), through: false }))).toEqual(["body:back", "body:front"]);
  });

  it("a frame that cuts through a body selects none of its faces that reach out, and the body not at all", () => {
    const scene = sceneOf([bodyOf(back, null)]);
    const b = screenBox(view, BACK_MIN, BACK_MAX);
    const half = { x0: b.x0 - 5, y0: b.y0 - 5, x1: (b.x0 + b.x1) / 2, y1: b.y1 + 5 };
    expect(selectInScene(scene, { region: frame(half, 0), filter: only("component", "body", "face"), through: false })).toEqual([]);
  });

  it("selects the faces that are entirely inside, one by one", () => {
    const scene = sceneOf([bodyOf(front, null)]);
    // The top face (id 1) of the small box: a frame around its corners only.
    const corners = [[-20, -80, 20], [20, -80, 20], [20, -50, 20], [-20, -50, 20]] as const;
    const pts = corners.map((c) => worldToScreen(view, lens, [...c])!);
    const box = { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) };
    const hits = selectInScene(scene, { region: frame(box, 1), filter: only("face"), through: false });
    expect(keys(hits)).toEqual(["face:front:1"]);
  });
});

describe("a frame from right to left also selects what it touches", () => {
  it("a thin frame inside the small box touches only its front face and the body, and the big one behind stays unselected", () => {
    const scene = sceneOf([bodyOf(front, null), bodyOf(back, null)]);
    const p = worldToScreen(view, lens, [0, -80, 10])!; // the middle of the small box's front face
    const region = rectRegion([p.x + 3, p.y + 3], [p.x - 3, p.y - 3])!;
    expect(region.kind === "rect" && region.mode).toBe("touching");
    const hits = selectInScene(scene, { region, filter: only("body", "face"), through: false });
    expect(keys(hits)).toEqual(["body:front", "face:front:2"]);
  });

  it("with Durch auswählen the hidden body behind it is touched too", () => {
    const scene = sceneOf([bodyOf(front, null), bodyOf(back, null)]);
    const p = worldToScreen(view, lens, [0, -80, 10])!;
    const region = rectRegion([p.x + 3, p.y + 3], [p.x - 3, p.y - 3])!;
    const visible = selectInScene(scene, { region, filter: only("body"), through: false });
    const through = selectInScene(scene, { region, filter: only("body"), through: true });
    expect(keys(visible)).toEqual(["body:front"]);
    expect(keys(through)).toEqual(["body:back", "body:front"]);
  });

  it("a frame over empty ground selects nothing", () => {
    const scene = sceneOf([bodyOf(front, null)]);
    expect(selectInScene(scene, { region: rectRegion([900, 20], [850, 60])!, filter: ALL_SELECT_FILTERS, through: false })).toEqual([]);
  });
});

describe("what is hidden is selected only with Durch auswählen", () => {
  // A small box that lies completely behind a big one as seen from the eye.
  const wall = boxBody("wall", [-60, -40, 0], [60, -20, 80]);
  const hidden = boxBody("hidden", [-10, 40, 10], [10, 60, 30]);
  const scene = (extra: Partial<SelectScene> = {}) => sceneOf([bodyOf(wall, null), bodyOf(hidden, null)], { ...view, azimuth: 0, elevation: 0 }, extra);
  const eye: ViewState = { ...view, azimuth: 0, elevation: 0 };

  it("a frame over the hidden box selects the wall only; with the option it takes the hidden box as well", () => {
    const p = worldToScreen(eye, lens, [0, 50, 20])!;
    const region = rectRegion([p.x + 40, p.y + 40], [p.x - 40, p.y - 40])!;
    expect(keys(selectInScene(scene(), { region, filter: only("body"), through: false }))).toEqual(["body:wall"]);
    expect(keys(selectInScene(scene(), { region, filter: only("body"), through: true }))).toEqual(["body:hidden", "body:wall"]);
  });

  it("a frame from left to right around the hidden box only selects it with the option", () => {
    const b = screenBox(eye, [-10, 40, 10], [10, 60, 30]);
    const region = frame(b, 4);
    expect(keys(selectInScene(scene(), { region, filter: only("body"), through: false }))).toEqual([]);
    expect(keys(selectInScene(scene(), { region, filter: only("body"), through: true }))).toEqual(["body:hidden"]);
  });
});

describe("edges", () => {
  it("a frame from left to right selects the edges whose visible parts lie inside; hidden edges are left out", () => {
    const scene = sceneOf([bodyOf(front, null)]);
    const b = screenBox(view, FRONT_MIN, FRONT_MAX);
    const hits = selectInScene(scene, { region: frame(b, 4), filter: only("edge"), through: false });
    // Three faces face the eye; the three edges at the hidden corner are not visible, the other nine are.
    expect(hits).toHaveLength(9);
    const through = selectInScene(scene, { region: frame(b, 4), filter: only("edge"), through: true });
    expect(through).toHaveLength(12);
  });

  it("a brush stroke across one edge selects it", () => {
    const scene = sceneOf([bodyOf(front, null)]);
    // The vertical edge at x = 20, y = -80 (the corner nearest the eye in this view): a short stroke across it.
    const a = worldToScreen(view, lens, [20, -80, 0])!;
    const z = worldToScreen(view, lens, [20, -80, 20])!;
    const mid: Vec2 = [(a.x + z.x) / 2, (a.y + z.y) / 2];
    const region = paintRegion([[mid[0] - 12, mid[1]], [mid[0] + 12, mid[1]]], 3)!;
    const hits = selectInScene(scene, { region, filter: only("edge"), through: false });
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits.every((h) => h.kind === "edge")).toBe(true);
  });

  it("a wireframe lets edges behind a body count", () => {
    const wall = boxBody("wall", [-60, -40, 0], [60, -20, 80]);
    const hidden = boxBody("hidden", [-10, 40, 10], [10, 60, 30]);
    const eye: ViewState = { ...view, azimuth: 0, elevation: 0 };
    const b = screenBox(eye, [-10, 40, 10], [10, 60, 30]);
    const solid = sceneOf([bodyOf(wall, null), bodyOf(hidden, null)], eye);
    const wire = sceneOf([bodyOf(wall, null), bodyOf(hidden, null)], eye, { linesSeeThrough: true });
    const region = rectRegion([b.x0 - 4, b.y0 - 4], [b.x1 + 4, b.y1 + 4])!;
    const inFront = selectInScene(solid, { region, filter: only("edge"), through: false }).filter((r) => r.kind === "edge" && r.bodyId === "hidden");
    const seeThrough = selectInScene(wire, { region, filter: only("edge"), through: false }).filter((r) => r.kind === "edge" && r.bodyId === "hidden");
    expect(inFront).toEqual([]);
    expect(seeThrough.length).toBeGreaterThan(0);
  });
});

describe("components", () => {
  const one = boxBody("one", [-60, -20, 0], [-20, 20, 30]);
  const two = boxBody("two", [20, -20, 0], [60, 20, 30]);
  const scene = () => sceneOf([bodyOf(one, "c1"), bodyOf(two, "c1")]);

  it("a frame around both bodies selects the component (and the bodies, with their filters)", () => {
    const b = screenBox(view, [-60, -20, 0], [60, 20, 30]);
    expect(keys(selectInScene(scene(), { region: frame(b, 6), filter: only("component"), through: false }))).toEqual(["component:c1"]);
    expect(keys(selectInScene(scene(), { region: frame(b, 6), filter: only("component", "body"), through: false }))).toEqual(["body:one", "body:two", "component:c1"]);
  });

  it("a frame around one body selects that body but not the component, because the other body is still visible outside", () => {
    const b = screenBox(view, [-60, -20, 0], [-20, 20, 30]);
    expect(keys(selectInScene(scene(), { region: frame(b, 6), filter: only("component", "body"), through: false }))).toEqual(["body:one"]);
  });

  it("a touching frame on one body selects the whole component", () => {
    const p = worldToScreen(view, lens, [-40, -20, 15])!;
    const region = rectRegion([p.x + 4, p.y + 4], [p.x - 4, p.y - 4])!;
    expect(keys(selectInScene(scene(), { region, filter: only("component"), through: false }))).toEqual(["component:c1"]);
  });

  it("a body without a component is never a component hit", () => {
    const loose = sceneOf([bodyOf(one, null)]);
    const b = screenBox(view, [-60, -20, 0], [-20, 20, 30]);
    expect(selectInScene(loose, { region: frame(b, 6), filter: only("component"), through: false })).toEqual([]);
  });
});

describe("the filters", () => {
  it("only the kinds that are switched on come back", () => {
    const scene = sceneOf([bodyOf(front, "c")]);
    const b = screenBox(view, FRONT_MIN, FRONT_MAX);
    const kinds = (f: SelectFilter) => new Set(selectInScene(scene, { region: frame(b, 6), filter: f, through: false }).map((r) => r.kind));
    expect([...kinds(ALL_SELECT_FILTERS)].sort()).toEqual(["body", "component", "edge", "face"]);
    expect([...kinds(only("face"))]).toEqual(["face"]);
    expect([...kinds(only("edge"))]).toEqual(["edge"]);
    expect([...kinds(only())]).toEqual([]);
  });

  it("the results come in the order components, bodies, faces, edges, sketch lines", () => {
    const sketchLine = buildSegments([{ owner: 5, points: [[-15, -75, 20], [15, -55, 20]] }]);
    const scene = sceneOf([bodyOf(front, "c")], view, { sketches: [{ id: "sk", buffers: [sketchLine] }] });
    const b = screenBox(view, FRONT_MIN, FRONT_MAX);
    const order = selectInScene(scene, { region: frame(b, 6), filter: ALL_SELECT_FILTERS, through: false }).map((r) => r.kind);
    const rank = ["component", "body", "face", "edge", "sketch"];
    expect([...order].sort((x, y) => rank.indexOf(x) - rank.indexOf(y))).toEqual(order);
    expect(order).toContain("sketch");
  });

  it("a sketch line is selected by a frame around it", () => {
    const line = buildSegments([{ owner: 5, points: [[-15, -75, 20], [15, -55, 20]] }]);
    const scene = sceneOf([], view, { sketches: [{ id: "sk", buffers: [line] }] });
    const a = worldToScreen(view, lens, [-15, -75, 20])!;
    const z = worldToScreen(view, lens, [15, -55, 20])!;
    const box = { x0: Math.min(a.x, z.x), y0: Math.min(a.y, z.y), x1: Math.max(a.x, z.x), y1: Math.max(a.y, z.y) };
    expect(keys(selectInScene(scene, { region: frame(box, 4), filter: only("sketch"), through: false }))).toEqual(["sketch:sk:5"]);
    expect(selectInScene(scene, { region: frame(box, 4), filter: only("face"), through: false })).toEqual([]);
  });
});

describe("a lasso", () => {
  const around = (b: { x0: number; y0: number; x1: number; y1: number }, pad: number, clockwise: boolean): Vec2[] => {
    const pts: Vec2[] = [[b.x0 - pad, b.y0 - pad], [b.x1 + pad, b.y0 - pad], [b.x1 + pad, b.y1 + pad], [b.x0 - pad, b.y1 + pad]];
    return clockwise ? pts : pts.reverse();
  };

  it("drawn clockwise around a body selects it, drawn the other way round it selects what it touches", () => {
    const scene = sceneOf([bodyOf(front, null), bodyOf(back, null)]);
    const b = screenBox(view, FRONT_MIN, FRONT_MAX);
    const cw = lassoRegion(around(b, 8, true))!;
    const ccw = lassoRegion(around(b, 8, false))!;
    expect(cw.mode).toBe("inside");
    expect(ccw.mode).toBe("touching");
    expect(keys(selectInScene(scene, { region: cw, filter: only("body"), through: false }))).toEqual(["body:front"]);
    // Touching: the loop also meets the part of the big body that shows around the small one.
    expect(keys(selectInScene(scene, { region: ccw, filter: only("body"), through: false }))).toEqual(["body:back", "body:front"]);
  });
});

describe("the same selection in an orthographic view", () => {
  it("selects the same bodies for the same frame", () => {
    const scene = sceneOf([bodyOf(front, null), bodyOf(back, null)], ortho);
    expect(keys(selectInScene(scene, { region: frame(screenBox(ortho, FRONT_MIN, FRONT_MAX), 6), filter: only("body"), through: false }))).toEqual(["body:front"]);
    const p = worldToScreen(ortho, lens, [0, -80, 10])!;
    const region = rectRegion([p.x + 3, p.y + 3], [p.x - 3, p.y - 3])!;
    expect(keys(selectInScene(scene, { region, filter: only("body"), through: false }))).toEqual(["body:front"]);
    expect(keys(selectInScene(scene, { region, filter: only("body"), through: true }))).toEqual(["body:back", "body:front"]);
  });
});

describe("a body that a section cuts", () => {
  // The plane in the middle of the body at the front: the half towards the eye is hidden.
  const plane: CutPlane = { point: [0, -65, 0], normal: [0, -1, 0] };
  const cut = (data: BodyData, closed = true): SceneBody => {
    const bounds = boundsOfPositions(data.positions);
    const left = cutBody(data, bounds, plane, closed ? outlineOf(data, bounds, plane, true) : null);
    return { id: data.id, component: null, positions: left.positions, indices: left.indices, faces: buildFaceIndex(left.faceIds), edges: data.edges ? cutSegments(bodyEdgeSegments(data.edges), plane, cutTolerance(bounds)) : null };
  };
  const everything = (scene: SelectScene, region: Region, through = false) => selectInScene(scene, { region, filter: only("body", "face", "edge"), through });

  it("has nothing to select on the hidden side, with a frame, freehand or the brush, also through everything", () => {
    const scene = sceneOf([cut(front)]);
    // A spot on the top face near the front edge: the half that is gone. Behind it lies nothing.
    const s = worldToScreen(view, lens, [0, -79, 0])!;
    const regions: Region[] = [
      rectRegion([s.x + 5, s.y - 3], [s.x - 5, s.y + 3])!,
      lassoRegion([[s.x - 5, s.y - 3], [s.x - 5, s.y + 3], [s.x + 5, s.y + 3], [s.x + 5, s.y - 3]])!,
      paintRegion([[s.x - 4, s.y], [s.x + 4, s.y]], 2)!,
    ];
    for (const region of regions) {
      expect(everything(sceneOf([bodyOf(front, null)]), region).length).toBeGreaterThan(0);
      expect(everything(scene, region)).toEqual([]);
      expect(everything(scene, region, true)).toEqual([]);
    }
  });

  it("is selected as a whole by a frame that holds what is left of it, and its closed cut is no face", () => {
    const scene = sceneOf([cut(front)]);
    const left = screenBox(view, [-20, -65, 0], FRONT_MAX);
    const hits = everything(scene, frame(left, 1));
    expect(keys(hits)).toContain("body:front");
    expect(hits.flatMap((ref) => (ref.kind === "face" ? [ref.faceId] : [])).filter((id) => id < 0)).toEqual([]);
    // The front face of the box lies on the hidden side: it is not among them.
    const whole = everything(sceneOf([bodyOf(front, null)]), frame(screenBox(view, FRONT_MIN, FRONT_MAX), 1));
    expect(hits.filter((r) => r.kind === "face").length).toBeLessThan(whole.filter((r) => r.kind === "face").length);
  });

  it("hides what is behind its closed cut, and an open cut lets it be seen", () => {
    const middle = worldToScreen(view, lens, [0, -65, 10])!;
    const region = rectRegion([middle.x + 4, middle.y - 4], [middle.x - 4, middle.y + 4])!;
    const behind = (closed: boolean) => keys(everything(sceneOf([cut(front, closed), bodyOf(back, null)]), region)).filter((k) => k.startsWith("body:"));
    expect(behind(true)).toEqual(["body:front"]);
    // Through an open cut the eye meets the inside of the box: the walls still belong to it and hide the body behind.
    expect(behind(false)).toContain("body:front");
  });
});
