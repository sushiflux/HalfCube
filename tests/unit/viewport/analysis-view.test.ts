// The analysis displays of a view as a whole (viewport/three-analysis.ts): under a section everything that lies on a body goes with that body and nothing else is
// cut, for a section of all bodies and of one component, also when the section moves to other bodies later; the colours of every look are the analysis' own, on
// both sides of a face; and what is painted for the pixels of a monitor follows to another one.
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { AnalysisView } from "../../../app/src/viewport/three-analysis.ts";
import type { AnalysisFrame } from "../../../app/src/viewport/analysis-part.ts";
import { cameraBasis, DEFAULT_FOV_Y, type ViewState } from "../../../app/src/viewport/camera.ts";
import type { AnalysisContent, AnalysisLook, AnalysisSurface, BodyData } from "../../../app/src/viewport/types.ts";
import { testHost } from "./analysis-host.ts";

const square = { positions: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]) };
const values = Float32Array.from([0, 1, 2, 3]);
const looks: AnalysisLook[] = [
  { kind: "zebra", direction: "horizontal", spacingDeg: 14, fixedTo: "view" },
  { kind: "curvature", values, range: { lo: 0, hi: 1 }, sequential: false },
  { kind: "scalar", values, range: { lo: 0, hi: 1 }, scale: { kind: "bands", colours: ["#102030", "#a0b0c0"] } },
  { kind: "environment", environment: "room" },
  { kind: "groups", values },
];
const surface = (bodyId: string, look: AnalysisLook): AnalysisSurface => ({ key: `${bodyId}:${look.kind}`, bodyId, replacesFaces: null, showEdges: true, ...square, look });
const meshBody = (id: string): BodyData => ({ id, positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: new Float32Array(9), indices: Uint32Array.from([0, 1, 2]), faceIds: Uint32Array.from([0]), mesh: true });
const line = Float32Array.from([0, 0, 0, 1, 0, 0]);

/** Everything a section has to do with, on the bodies a and b, and what lies on no body. */
const content = (): AnalysisContent => ({
  surfaces: ["a", "b"].flatMap((id) => looks.map((look) => surface(id, look))),
  combs: [{ key: "comb:a", bodyId: "a", teeth: line, envelope: line }, { key: "comb:b", bodyId: "b", teeth: line, envelope: null }, { key: "comb:sketch", teeth: line, envelope: null }],
  lines: [{ key: "iso:a", bodyId: "a", look: "isocurveU", segments: line }, { key: "iso:b", bodyId: "b", look: "isocurveV", segments: line }],
});

const drawn = (group: THREE.Object3D): number => {
  let n = 0;
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; });
  return n;
};
const frame = (): AnalysisFrame => {
  const view: ViewState = { target: [0, 0, 0], azimuth: 0.4, elevation: 0.5, distance: 100 };
  const b = cameraBasis(view);
  return { eye: b.eye, right: b.right, up: b.up, forward: b.forward, view, lens: { fovY: DEFAULT_FOV_Y, width: 800, height: 600 } };
};

describe("what a section cuts of the analyses", () => {
  // Per body: five surfaces, its lines and the lines of its triangles; a has a comb with an envelope, b one without, one more stands on a sketch.
  const setup = (cut: string[] | null) => {
    const { state, host } = testHost({ bodies: [meshBody("a"), meshBody("b")], plane: cut && { point: [0, 0, 5], normal: [0, 0, 1] }, cut: cut ?? [] });
    const view = new AnalysisView(host);
    view.set(content());
    view.refreshDepthSlots();
    view.shownChanged();
    return { state, view, count: () => [drawn(view.group), drawn(view.cutGroup)] };
  };
  const whole = setup(null).count()[0]!;

  it("is nothing without a section", () => {
    expect(setup(null).count()).toEqual([whole, 0]);
    expect(whole).toBeGreaterThanOrEqual(17);
  });

  it("is everything that lies on a body for all bodies, and only what lies on the bodies of one component: the comb on a sketch never", () => {
    const [left, all] = setup(["a", "b"]).count();
    expect(left! + all!).toBe(whole);
    const ofA = setup(["a"]).count(), ofB = setup(["b"]).count();
    expect(ofA[1]! + ofB[1]!).toBe(all);
    expect(ofA[1]).toBeGreaterThan(ofB[1]!);
    expect(ofA[0]! + ofA[1]!).toBe(whole);
    const { view } = setup(["a", "b"]);
    const meshes: THREE.Object3D[] = [];
    view.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
    expect(meshes.length).toBe(left);
    expect(left).toBeGreaterThan(0);
  });

  it("follows the section to other bodies and goes back when it is switched off, without anything made again", () => {
    const { state, view, count } = setup(["a"]);
    const before = new Set<THREE.Object3D>();
    for (const g of [view.group, view.cutGroup]) g.traverse((o) => before.add(o));
    state.cut = ["b"];
    view.shownChanged();
    expect(count()).toEqual(setup(["b"]).count());
    state.plane = null;
    view.shownChanged();
    expect(count()).toEqual([whole, 0]);
    for (const g of [view.group, view.cutGroup]) g.traverse((o) => expect(before.has(o)).toBe(true));
    view.dispose();
    expect(count()).toEqual([0, 0]);
  });

  it("holds for content that comes while the section is there", () => {
    const { view, count } = setup(["a"]);
    const there = count();
    view.set(null);
    view.set(content());
    view.refreshDepthSlots();
    expect(count()).toEqual(there);
  });
});

describe("the colours of an analysis", () => {
  it("are written as they are in every look: no light, no ambient occlusion, no fog and no tone curve of the view, on both sides of a face", () => {
    const { host } = testHost({ bodies: [meshBody("a")] });
    const view = new AnalysisView(host);
    view.set({ surfaces: looks.map((look) => surface("a", look)), combs: [] });
    const materials: THREE.MeshBasicNodeMaterial[] = [];
    view.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.getAttribute("normal")) materials.push((o as THREE.Mesh).material as THREE.MeshBasicNodeMaterial);
    });
    expect(materials).toHaveLength(looks.length);
    for (const m of materials) expect([m.lights, m.side, m.transparent]).toEqual([false, THREE.DoubleSide, false]);
    view.dispose();
  });

  it("change nothing of the shadow on the ground: the surface casts it for the faces it replaces", () => {
    const { host } = testHost({ bodies: [meshBody("a")] });
    const view = new AnalysisView(host);
    view.set({ surfaces: [surface("a", looks[0]!)], combs: [] });
    const meshes: THREE.Mesh[] = [];
    view.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    expect(meshes.map((m) => m.castShadow)).toEqual([true]);
    view.dispose();
  });
});

describe("a body the view does not have", () => {
  /** What is drawn of the analyses: the meshes and line groups that are visible all the way up to the view's group. */
  const shownMeshes = (view: AnalysisView): number => {
    let n = 0;
    const walk = (o: THREE.Object3D): void => {
      if (!o.visible) return;
      if ((o as THREE.Mesh).isMesh) n++;
      o.children.forEach(walk);
    };
    walk(view.group);
    walk(view.cutGroup);
    return n;
  };
  const surfacesAndCombs = (): AnalysisContent => ({
    surfaces: ["a", "b"].map((id) => surface(id, looks[0]!)),
    combs: [{ key: "comb:a", bodyId: "a", teeth: line, envelope: null }, { key: "comb:b", bodyId: "b", teeth: line, envelope: null }, { key: "comb:sketch", teeth: line, envelope: null }],
  });

  it("gets nothing drawn on it: its surface and its comb stay out, what lies on no body (a comb on a sketch) stays", () => {
    const { state, host } = testHost({ bodies: [meshBody("a"), meshBody("b")] });
    const view = new AnalysisView(host);
    view.set(surfacesAndCombs());
    view.refreshDepthSlots();
    const all = shownMeshes(view);
    // The eye of b goes off: the view has no b any more, the content for it is still there (the answer of the engine has not changed).
    state.bodies = [meshBody("a")];
    view.refreshDepthSlots();
    const without = shownMeshes(view);
    expect(without).toBeLessThan(all);
    // The same as a view that never had b or anything for it.
    const alone = new AnalysisView(testHost({ bodies: [meshBody("a")] }).host);
    alone.set({ surfaces: [surface("a", looks[0]!)], combs: [{ key: "comb:a", bodyId: "a", teeth: line, envelope: null }, { key: "comb:sketch", teeth: line, envelope: null }] });
    alone.refreshDepthSlots();
    expect(without).toBe(shownMeshes(alone));
    alone.dispose();
    expect(view.info().surfaces).toBe(2);
    // The content is replaced while b is out: the new surface for it is not drawn either.
    view.set(surfacesAndCombs());
    view.setSurfacesVisible(true);
    expect(shownMeshes(view)).toBe(without);
    // b comes back: it is drawn again, with nothing made again.
    state.bodies = [meshBody("a"), meshBody("b")];
    view.refreshDepthSlots();
    expect(shownMeshes(view)).toBe(all);
    view.dispose();
  });

  it("keeps the faces switched off when they are, also when the body comes back", () => {
    const { state, host } = testHost({ bodies: [meshBody("a")] });
    const view = new AnalysisView(host);
    view.set(surfacesAndCombs());
    view.setSurfacesVisible(false);
    state.bodies = [meshBody("a"), meshBody("b")];
    view.refreshDepthSlots();
    const surfaces: THREE.Mesh[] = [];
    view.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.getAttribute("normal")) surfaces.push(o as THREE.Mesh); });
    expect(surfaces.length).toBeGreaterThan(0);
    expect(surfaces.every((m) => !m.visible)).toBe(true);
    view.dispose();
  });
});

describe("another monitor", () => {
  it("gives the lines of the triangles the width of its pixels with the next frame", () => {
    const { state, host } = testHost({ bodies: [meshBody("a")], pixelRatio: 1 });
    const view = new AnalysisView(host);
    view.refreshDepthSlots();
    view.updateFrame(frame());
    expect(view.info().parts?.meshLines).toMatchObject({ devicePixels: 1 });
    state.pixelRatio = 1.75;
    view.updateFrame(frame());
    expect(view.info().parts?.meshLines).toMatchObject({ devicePixels: 1.75 });
    view.dispose();
  });
});
