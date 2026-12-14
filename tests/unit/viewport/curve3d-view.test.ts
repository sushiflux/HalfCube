// The 3D curve in the view and the browser: the pickable item of a curve step, its segments by state, the start dot and the arrow
// only on a marked curve, its look in every theme (the line type "3D-Kurve", at least 3:1 against the view), a click near it, and the browser
// folder "3D-Kurven" with its eyes.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { ConstructionPlaneFeature, Curve3dFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { constructionPickablesOf } from "../../../app/src/screens/main/construction-pickables.ts";
import { buildTree, CONSTRUCTION_FOLDER_ID, CURVES_FOLDER_ID, eyeStepsOfRow, initiallyExpanded, type TreeText } from "../../../app/src/screens/main/tree-model.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { getTheme, modes, themeKeys } from "../../../app/src/theme/themes.ts";
import { DEFAULT_FOV_Y, screenRay, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { constructionCandidates, type ConstructionCurveItem } from "../../../app/src/viewport/construction-pick.ts";
import { AXIS_DEPTH_SLOT, CURVE_DEPTH_SLOT, DEPTH_SLOT_STEP, depthBias } from "../../../app/src/viewport/depth.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import { CURVE_MARKED_WIDTH_FACTOR, CurveView, curveBuffer, curveEnds, curveLook, curveMarks, curveSegments } from "../../../app/src/viewport/three-curves.ts";
import { FillMesh } from "../../../app/src/viewport/three-fill-mesh.ts";

const curve = (id: string, visible = true): Curve3dFeature => ({
  id,
  type: "curve3d",
  name: `Kurve ${id}`,
  component: "root",
  visible,
  definition: { kind: "intersection", first: { kind: "originPlane", plane: "xz" }, second: { kind: "body", body: "b1" } },
});
const plane = (id: string): ConstructionPlaneFeature => ({ id, type: "constructionPlane", name: `Ebene ${id}`, component: "root", visible: true, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: 5, unit: "mm" } } });
const docWith = (...f: (Curve3dFeature | ConstructionPlaneFeature)[]): HalfCubeDocument => ({ ...createEmptyDocument({ rootName: "Teil" }), timeline: f });
const built = (featureId: string, closed = false, state: StepStatus["state"] = "ok"): StepStatus => ({
  featureId,
  state,
  cached: false,
  ms: 0,
  curve: {
    pieces: [
      { name: `${featureId}:x:a+plane#1`, points: [{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, { x: 10, y: 10, z: 0 }] },
      { name: `${featureId}:x:a+plane#2`, points: [{ x: 0, y: 0, z: 20 }, { x: 0, y: 0, z: 30 }] },
    ],
    chains: 2,
    closed,
    length: 30,
  },
});

const item: ConstructionCurveItem = {
  type: "curve",
  stepId: "f9",
  polylines: [
    [[0, 0, 0], [10, 0, 0], [10, 10, 0]],
    [[0, 0, 20], [0, 0, 30]],
  ],
  closed: false,
};

describe("the item of a 3D curve", () => {
  it("is made from the pieces the engine reports for a shown curve that was built, and from nothing else", () => {
    expect(constructionPickablesOf(docWith(curve("f9")), [built("f9")])).toEqual([item]);
    expect(constructionPickablesOf(docWith(curve("f9")), [built("f9", false, "warning")])).toEqual([item]);
    expect(constructionPickablesOf(docWith(curve("f9", false)), [built("f9")])).toEqual([]);
    expect(constructionPickablesOf(docWith(curve("f9")), [built("f9", false, "error")])).toEqual([]);
    expect(constructionPickablesOf(docWith(curve("f9")), [{ featureId: "f9", state: "ok", cached: false, ms: 0 }])).toEqual([]);
  });

  it("is drawn by state, segment by segment", () => {
    const other: ConstructionCurveItem = { ...item, stepId: "f10", polylines: [[[1, 1, 1], [2, 2, 2]]] };
    const segments = curveSegments([item, other], (id) => (id === "f10" ? "selected" : "rest"));
    expect(segments.rest).toEqual([0, 0, 0, 10, 0, 0, 10, 0, 0, 10, 10, 0, 0, 0, 20, 0, 0, 30]);
    expect(segments.selected).toEqual([1, 1, 1, 2, 2, 2]);
    expect(segments.hover).toEqual([]);
  });

  it("starts where its first piece starts and ends where its last piece ends, with the directions there", () => {
    expect(curveEnds(item)).toEqual({ start: [0, 0, 0], startDir: [1, 0, 0], end: [0, 0, 30], endDir: [0, 0, 1] });
    expect(curveEnds({ ...item, polylines: [[[1, 1, 1]]] })).toBeNull();
  });

  it("carries a start dot and one arrow when it is marked: a fan of 16 triangles and one more", () => {
    const marks = curveMarks(item, { forward: [0, 1, 0], pixelsPerMmAt: () => 2 });
    expect(marks).toHaveLength((16 + 1) * 9);
    // The arrow's tip is the end of an open curve.
    expect(marks.slice(16 * 9, 16 * 9 + 3)).toEqual([0, 0, 30]);
    // A closed curve has its arrow a little after the start, pointing on.
    const closed = curveMarks({ ...item, closed: true }, { forward: [0, 1, 0], pixelsPerMmAt: () => 2 });
    expect(closed[16 * 9]).toBeGreaterThan(0);
    expect(closed[16 * 9 + 2]).toBe(0);
  });

  it("is found by a click near its line, as a construction item of its step", () => {
    const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
    const view: ViewState = { target: [5, 0, 10], azimuth: 0.55, elevation: 0.45, distance: 120 };
    const p = worldToScreen(view, lens, [10, 5, 0]);
    if (!p) throw new Error("the point is in front of the camera");
    const found = constructionCandidates([item], { view, lens, ray: screenRay(view, lens, p.x, p.y), x: p.x, y: p.y });
    expect(found.axis?.ref).toEqual({ kind: "construction", stepId: "f9" });
    const far = constructionCandidates([item], { view, lens, ray: screenRay(view, lens, p.x + 200, p.y), x: p.x + 200, y: p.y });
    expect(far.axis).toBeNull();
  });
});

describe("a 3D curve far from the origin", () => {
  // 3 000 000 mm out a float32 has steps of 0.25 mm; the curve must reach the line layers as float64 and be anchored there, like the other layers.
  const FAR = 3_000_000;
  const farItem: ConstructionCurveItem = { type: "curve", stepId: "f9", polylines: [[[FAR + 0.001, 0, 0], [FAR + 10.002, 0, 0]]], closed: false };
  const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
  const viewAt: ViewState = { target: [FAR + 5, 0, 0], azimuth: 0.55, elevation: 0.45, distance: 60 };

  it("is handed to the line layers as float64 numbers, and as float32 near the origin", () => {
    const buffer = curveBuffer(curveSegments([farItem], () => "rest").rest);
    expect(buffer).toBeInstanceOf(Float64Array);
    expect(Array.from(buffer)).toEqual([FAR + 0.001, 0, 0, FAR + 10.002, 0, 0]);
    expect(curveBuffer(curveSegments([item], () => "rest").rest)).toBeInstanceOf(Float32Array);
  });

  it("is anchored near the curve in every layer: the layer sits at the curve, its own numbers stay small, and the segments are not rounded to the float32 grid first", () => {
    const curves = new CurveView();
    expect(curves.update({ items: [farItem], hover: null, selection: [], style: styleFromTheme("praezision", "light"), view: viewAt, lens })).toBe(true);
    const anchored: number[] = [];
    let smallest = Infinity;
    curves.group.traverse((o) => {
      const geometry = (o as { geometry?: { attributes?: Record<string, { data?: { array: ArrayLike<number> } }> } }).geometry;
      const start = geometry?.attributes?.instanceStart;
      // The layers of the states nothing is in are hidden placeholders.
      if (!start?.data || !o.parent?.visible) return;
      anchored.push(o.parent?.position.x ?? 0);
      for (const v of Array.from(start.data.array)) smallest = Math.min(smallest, Math.abs(v));
      expect(Math.max(...Array.from(start.data.array).map(Math.abs))).toBeLessThan(100);
    });
    expect(anchored.length).toBeGreaterThan(0);
    for (const x of anchored) expect(Math.abs(x - (FAR + 5))).toBeLessThan(8);
    // The curve's start lies 0.001 mm past the anchor's float32 grid point: only a float64 path keeps that (float32 would give 0 or 0.25).
    const layer = (curves as unknown as { parts: Record<string, { line: { group: { position: { x: number } }; center: { x: number } } }> }).parts.rest!.line;
    expect(layer.center.x).toBeCloseTo(FAR + 5.0015, 3);
  });

  it("puts the marks (dot and arrow) on the fill mesh anchored near them, from float64 corners", () => {
    const fill = new FillMesh();
    fill.set([FAR + 0.001, 0, 0, FAR + 1.001, 0, 0, FAR + 0.001, 1, 0]);
    expect(Math.abs(fill.mesh.position.x - (FAR + 0.5))).toBeLessThan(2);
    const position = fill.mesh.geometry.getAttribute("position");
    // The relative corners keep the millimetre steps of the input to a micrometre: the difference of two corners is 1 mm, not a multiple of 0.25 mm off.
    expect(position.getX(1) - position.getX(0)).toBeCloseTo(1, 6);
    expect(position.getX(0) + fill.mesh.position.x).toBeCloseTo(FAR + 0.001, 4);
  });
});

describe("the depth of a 3D curve", () => {
  it("is pulled towards the eye by the share the axes are pushed back, so the face it lies on and the face rising from it never cover it", () => {
    expect(CURVE_DEPTH_SLOT).toBe(-AXIS_DEPTH_SLOT);
    expect(depthBias(CURVE_DEPTH_SLOT, true)).toEqual({ scale: 1 + AXIS_DEPTH_SLOT * DEPTH_SLOT_STEP, add: 0 });
    expect(depthBias(CURVE_DEPTH_SLOT, false).add).toBeLessThan(0);
    // Every other slot still pushes back or leaves the depth alone.
    expect(depthBias(0, true)).toEqual({ scale: 1, add: 0 });
    expect(depthBias(AXIS_DEPTH_SLOT, true).scale).toBeLessThan(1);
  });
});

describe("the look of a 3D curve in every theme", () => {
  for (const key of themeKeys) {
    for (const mode of modes) {
      it(`${key} ${mode}: the line type of its own, wider and in the hover or selection colour when marked, readable on the view`, () => {
        const s = styleFromTheme(key, mode);
        expect(s.lines.curve3d.color.toLowerCase()).toBe(getTheme(key).tokens[mode].curve3d.toLowerCase());
        expect(curveLook(s, "rest")).toEqual({ color: s.lines.curve3d.color, width: s.lines.curve3d.width });
        expect(curveLook(s, "hover")).toEqual({ color: s.lines.hover.color, width: s.lines.curve3d.width * CURVE_MARKED_WIDTH_FACTOR });
        expect(curveLook(s, "selected").color).toBe(s.lines.selection.color);
        // A graphic part against the view: at least 3:1 (WCAG 1.4.11).
        expect(contrastRatio(s.lines.curve3d.color, s.background)).toBeGreaterThanOrEqual(3);
        // Told apart from the construction lines it sits among.
        expect(s.lines.curve3d.color.toLowerCase()).not.toBe(s.lines.datum.color.toLowerCase());
      });
    }
  }
});

describe("the browser folder 3D-Kurven", () => {
  const text: TreeText = {
    origin: "Ursprung",
    planes: { xy: "Oben (XY)", xz: "Vorne (XZ)", yz: "Rechts (YZ)" },
    axes: { x: "X-Achse", y: "Y-Achse", z: "Z-Achse" },
    sketches: "Skizzen",
    bodies: "Körper",
    construction: "Konstruktion",
    curves3d: "3D-Kurven",
  };
  const open = new Set(initiallyExpanded);

  it("is open when the window starts, comes after Konstruktion and holds the curves, which Konstruktion does not", () => {
    const rows = buildTree({ doc: docWith(plane("f1"), curve("f2"), curve("f3", false)), steps: [], expanded: open, text });
    const construction = rows.findIndex((r) => r.id === CONSTRUCTION_FOLDER_ID);
    const curves = rows.findIndex((r) => r.id === CURVES_FOLDER_ID);
    expect(curves).toBeGreaterThan(construction);
    expect(rows.slice(construction + 1, curves).map((r) => r.id)).toEqual(["datum:f1"]);
    expect(rows[curves]).toMatchObject({ kind: "folder", label: "3D-Kurven", depth: 1, hasChildren: true, expanded: true, eye: { shown: true, covered: false } });
    expect(rows.slice(curves + 1, curves + 3).map((r) => [r.id, r.kind, r.datum, r.featureId, r.eye])).toEqual([
      ["datum:f2", "datum", "fnCurve3d", "f2", { shown: true, covered: false }],
      ["datum:f3", "datum", "fnCurve3d", "f3", { shown: false, covered: false }],
    ]);
  });

  it("is not there without a curve, and its eye and the eye of Konstruktion each switch their own steps", () => {
    const doc = docWith(plane("f1"), curve("f2"), curve("f3"));
    expect(buildTree({ doc: docWith(plane("f1")), steps: [], expanded: open, text }).some((r) => r.id === CURVES_FOLDER_ID)).toBe(false);
    expect(eyeStepsOfRow({ id: CURVES_FOLDER_ID, kind: "folder" }, doc)).toEqual(["f2", "f3"]);
    expect(eyeStepsOfRow({ id: CONSTRUCTION_FOLDER_ID, kind: "folder" }, doc)).toEqual(["f1"]);
    expect(eyeStepsOfRow({ id: "datum:f2", kind: "datum", featureId: "f2" }, doc)).toEqual(["f2"]);
    expect(eyeStepsOfRow({ id: "folder:bodies", kind: "folder" }, doc)).toBeNull();
  });
});
