// The display checkboxes of the sketch palette (Profil, Punkte, Hilfsgeometrie, Projizierte Geometrie): what each leaves out of the sketch view,
// that hidden geometry is neither drawn nor picked nor snapped to, that the shared corner of a normal and a construction line stays, and that
// nothing of it touches the sketch itself (the view is the same object before and after).
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ProjectedGeometry } from "../../../app/src/document/types.ts";
import type { SketchView } from "../../../app/src/model/editors.ts";
import { DEFAULT_FOV_Y, type Lens } from "../../../app/src/viewport/camera.ts";
import { allShown, curveHidden, displayOf, filterScene, hiddenParts, isHelperCurve, SHOW_ALL, type SketchDisplay } from "../../../app/src/viewport/sketch/display.ts";
import { frameOfView, viewLookingOnto } from "../../../app/src/viewport/sketch/frame.ts";
import { buildScene } from "../../../app/src/viewport/sketch/scene.ts";
import { ThreeSketchLayer, type SketchHost } from "../../../app/src/viewport/sketch/three-sketch-layer.ts";
import type { SketchLayerOptions } from "../../../app/src/viewport/sketch/types.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import { rectangleView } from "./sketch-fixtures.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 900, height: 600 };

const projected: ProjectedGeometry = {
  points: [{ id: "@a", x: -40, y: 0 }, { id: "@b", x: -40, y: 40 }],
  lines: [{ id: "@e1", p1: "@a", p2: "@b" }],
  circles: [],
  arcs: [],
};

/**
 * A rectangle (points p1..p4, lines l1..l4, region r1, fully determined), a construction line l5 (p5, p6), a centre line l6 (p7, p8), a construction
 * line l7 that shares the corner p1 with the rectangle (p1, p10), a free point p9 and a projected line @e1 (@a, @b) on the left.
 */
function fixtureView(): SketchView {
  const base = rectangleView({ withDimensions: false, state: "full" });
  const pt = (id: string, x: number, y: number) => ({ id, x, y, state: "under" as const });
  const line = (id: string, p1: string, p2: string, extra: object = {}) => ({ id, p1, p2, construction: true, state: "under" as const, ...extra });
  return {
    ...base,
    points: [...base.points, pt("p5", 0, -30), pt("p6", 60, -30), pt("p7", 0, 60), pt("p8", 60, 60), pt("p9", 90, 20), pt("p10", -20, -20)],
    lines: [...base.lines, line("l5", "p5", "p6"), line("l6", "p7", "p8", { role: "centerline" }), line("l7", "p1", "p10")],
    constraints: [],
    projected,
  };
}

function makeLayer(options: Partial<SketchLayerOptions> = {}, view: SketchView = fixtureView()) {
  const frame = frameOfView(view);
  const looking = viewLookingOnto(frame, { target: [30, 15, 0], azimuth: 0, elevation: 0, distance: 250 }, [30, 15, 0]);
  const group = new THREE.Group();
  const host: SketchHost = {
    group,
    getView: () => looking,
    getLens: () => lens,
    getStyle: () => styleFromTheme("praezision", "light"),
    requestRender: () => {},
    moveTo: () => {},
    setGridFrame: () => {},
  };
  const layer = new ThreeSketchLayer(host);
  const all: SketchLayerOptions = { highlight: "band", colour: "green", showConstraints: true, showDimensions: true, ...options };
  layer.setSketch(view, all);
  layer.beforeRender();
  const priv = layer as unknown as { drawn: { curves: { id: string }[]; points: { id: string }[] }; band: { visible: boolean }; pointDiscs: { count: number }; fill: { mesh: { visible: boolean } } };
  const pickAt = (u: number, v: number) => {
    const s = layer.toScreen(u, v);
    return layer.pick(s.x, s.y);
  };
  return { layer, view, priv, pickAt, set: (next: Partial<SketchLayerOptions>) => { layer.setSketch(view, { ...all, ...next }); layer.beforeRender(); } };
}

describe("displayOf", () => {
  it("shows everything for the two older options only (a missing member means shown)", () => {
    expect(displayOf({})).toEqual(SHOW_ALL);
    expect(allShown(displayOf({ showProfile: undefined }))).toBe(true);
  });
  it("takes a false member as hidden, one at a time", () => {
    expect(displayOf({ showProfile: false })).toEqual({ ...SHOW_ALL, profile: false });
    expect(displayOf({ showPoints: false })).toEqual({ ...SHOW_ALL, points: false });
    expect(displayOf({ showHelpers: false })).toEqual({ ...SHOW_ALL, helpers: false });
    expect(displayOf({ showProjected: false })).toEqual({ ...SHOW_ALL, projected: false });
  });
});

describe("what the display leaves out of the scene", () => {
  const view = fixtureView();
  const scene = buildScene(view);
  const hiddenOf = (d: Partial<SketchDisplay>) => hiddenParts(scene, view, { ...SHOW_ALL, ...d });

  it("is nothing while only the profile is off or everything is on (no filtering work)", () => {
    expect(hiddenOf({})).toBeNull();
    expect(hiddenOf({ profile: false })).toBeNull();
    expect(filterScene(scene, null)).toBe(scene);
  });

  it("knows helper curves: construction and centre lines of the sketch itself, never projected geometry", () => {
    expect(scene.curves.filter(isHelperCurve).map((c) => c.id)).toEqual(["l5", "l6", "l7"]);
    expect(scene.curves.filter((c) => curveHidden(c, { ...SHOW_ALL, helpers: false })).map((c) => c.id)).toEqual(["l5", "l6", "l7"]);
    expect(scene.curves.filter((c) => curveHidden(c, { ...SHOW_ALL, projected: false })).map((c) => c.id)).toEqual(["@e1"]);
  });

  it("Hilfsgeometrie: hides the helper curves and the points only they own, keeps the corner a normal line shares and free points", () => {
    const h = hiddenOf({ helpers: false })!;
    expect([...h.curves].sort()).toEqual(["l5", "l6", "l7"]);
    expect([...h.points].sort()).toEqual(["p10", "p5", "p6", "p7", "p8"]);
    expect(h.points.has("p1")).toBe(false);
    expect(h.points.has("p9")).toBe(false);
  });

  it("Projizierte Geometrie: hides the projected curves and points, nothing of the sketch itself", () => {
    const h = hiddenOf({ projected: false })!;
    expect([...h.curves]).toEqual(["@e1"]);
    expect([...h.points].sort()).toEqual(["@a", "@b"]);
  });

  it("Punkte: hides every point, no curve", () => {
    const h = hiddenOf({ points: false })!;
    expect(h.curves.size).toBe(0);
    expect(h.points.size).toBe(scene.points.length);
  });

  it("the filtered scene has only what is shown, the lookups by id still know everything", () => {
    const filtered = filterScene(scene, hiddenOf({ helpers: false, projected: false }));
    expect(filtered.curves.map((c) => c.id)).toEqual(["l1", "l2", "l3", "l4"]);
    expect(filtered.points.map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4", "p9"]);
    expect(filtered.curveById.has("l5")).toBe(true);
    expect(filtered.pointById.has("p5")).toBe(true);
  });
});

describe("the sketch layer with the display checkboxes", () => {
  it("shows and picks everything by default", () => {
    const t = makeLayer();
    expect(t.pickAt(30, -30)).toMatchObject({ kind: "line", id: "l5" });
    expect(t.pickAt(30, 60)).toMatchObject({ kind: "line", id: "l6" });
    expect(t.pickAt(-40, 20)).toMatchObject({ kind: "line", id: "@e1" });
    expect(t.pickAt(90, 20)).toEqual({ kind: "point", id: "p9" });
    expect(t.pickAt(30, 20)).toEqual({ kind: "region", key: "r1" });
    expect(t.priv.band.visible).toBe(true);
    expect(t.layer.hiddenIds?.().size).toBe(0);
  });

  it("Hilfsgeometrie off: construction and centre lines and their points are not drawn, not picked and not snapped to", () => {
    const t = makeLayer({ showHelpers: false });
    expect(t.priv.drawn.curves.map((c) => c.id)).toEqual(["@e1", "l1", "l2", "l3", "l4"]);
    expect(t.pickAt(30, -30)).toBeNull();
    expect(t.pickAt(30, 60)).toBeNull();
    expect(t.pickAt(0, -30)?.kind).not.toBe("point"); // on the v axis: the axis, no longer the point
    const mid = t.layer.toScreen(30, -30);
    expect(t.layer.snapFractions(mid.x, mid.y)).toBeNull();
    // The rest stays: the rectangle, its corner shared with a construction line, the projected line and the free point.
    expect(t.pickAt(30, 0)).toMatchObject({ kind: "line", id: "l1" });
    expect(t.pickAt(0, 0)).toEqual({ kind: "point", id: "p1" });
    expect(t.pickAt(-40, 20)).toMatchObject({ kind: "line", id: "@e1" });
    expect(t.pickAt(90, 20)).toEqual({ kind: "point", id: "p9" });
    expect([...t.layer.hiddenIds()].sort()).toEqual(["l5", "l6", "l7", "p10", "p5", "p6", "p7", "p8"]);
  });

  it("Hilfsgeometrie on again: they are back", () => {
    const t = makeLayer({ showHelpers: false });
    t.set({ showHelpers: true });
    expect(t.pickAt(30, -30)).toMatchObject({ kind: "line", id: "l5" });
    expect(t.priv.drawn.curves).toHaveLength(8);
    expect(t.layer.hiddenIds().size).toBe(0);
  });

  it("Projizierte Geometrie off: the projected edge and its points are gone, the sketch's own geometry stays", () => {
    const t = makeLayer({ showProjected: false });
    expect(t.priv.drawn.curves.map((c) => c.id)).not.toContain("@e1");
    expect(t.pickAt(-40, 20)).toBeNull();
    expect(t.pickAt(-40, 0)?.kind).not.toBe("point"); // on the u axis: the axis, no longer the point
    expect(t.pickAt(30, -30)).toMatchObject({ kind: "line", id: "l5" });
    expect(t.pickAt(0, 0)).toEqual({ kind: "point", id: "p1" });
  });

  it("Punkte off: no marker is drawn and no point is picked; curves are picked as before, and the origin stays", () => {
    const t = makeLayer({ showPoints: false });
    expect(t.priv.pointDiscs.count).toBe(0);
    expect(t.pickAt(90, 20)).toBeNull();
    expect(t.pickAt(60, 40)).toMatchObject({ kind: "line" });
    expect(t.pickAt(30, 0)).toMatchObject({ kind: "line", id: "l1" });
    const withPoints = makeLayer();
    expect(withPoints.priv.pointDiscs.count).toBeGreaterThan(0);
  });

  it("Profil off: no band or fill is drawn and the region cannot be picked", () => {
    const t = makeLayer({ showProfile: false });
    expect(t.priv.band.visible).toBe(false);
    expect(t.pickAt(30, 20)).toBeNull();
    expect(t.pickAt(30, 0)).toMatchObject({ kind: "line", id: "l1" });
    expect(t.layer.hiddenIds().has("r1")).toBe(true);
    const fill = makeLayer({ highlight: "fill" });
    expect(fill.priv.fill.mesh.visible).toBe(true);
    const noFill = makeLayer({ highlight: "fill", showProfile: false });
    expect(noFill.priv.fill.mesh.visible).toBe(false);
  });

  it("a selected element that a checkbox hides is not lit up", () => {
    const t = makeLayer({ showHelpers: false });
    t.layer.setSelection(["l5"]);
    t.layer.beforeRender();
    const priv = t.layer as unknown as { haloSelected: { visible: boolean } };
    expect(priv.haloSelected.visible).toBe(false);
    t.set({ showHelpers: true });
    t.layer.setSelection(["l5"]);
    t.layer.beforeRender();
    expect(priv.haloSelected.visible).toBe(true);
  });

  it("changes nothing of the sketch: the view handed over is the same object and its lists are untouched", () => {
    const view = fixtureView();
    const lines = view.lines.length;
    const points = view.points.length;
    const t = makeLayer({ showHelpers: false, showPoints: false, showProfile: false, showProjected: false }, view);
    expect(t.view).toBe(view);
    expect(view.lines).toHaveLength(lines);
    expect(view.points).toHaveLength(points);
    expect(view.profiles).toHaveLength(1);
  });
});
