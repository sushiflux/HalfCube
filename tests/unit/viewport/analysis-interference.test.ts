// The overlap part of the analysis view (viewport/analysis-interference.ts): one stripe mesh per overlap, the bodies that take part faded by a veil, the thick
// edge lines of the selection on the bodies of the chosen pair, nothing uploaded again for an overlap whose buffers did not change, and the colours of the theme.
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { themeKeys, type Mode } from "../../../app/src/theme/themes.ts";
import { createVolumesPart, edgeSegments, STRIPE_LOOK, stripePeriod, VEIL_SHARE, volumeEnd } from "../../../app/src/viewport/analysis-interference.ts";
import { linearAlpha } from "../../../app/src/viewport/sketch/band-colour.ts";
import { boundsOfXyz } from "../../../app/src/viewport/render-origin.ts";
import type { CutPlane } from "../../../app/src/viewport/section-clip.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import type { AnalysisVolume, BodyData } from "../../../app/src/viewport/types.ts";
import { testHost } from "./analysis-host.ts";

const box = (id: string, edges = true): BodyData => ({
  id,
  positions: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
  normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
  faceIds: Uint32Array.from([0, 0]),
  ...(edges ? { edges: { positions: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0]), offsets: Uint32Array.from([0, 3, 6]), ids: Uint32Array.from([0, 1]) } } : {}),
});

const volume = (key: string, bodies: [string, string], emphasized = false, positions = Float32Array.from([0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2])): AnalysisVolume => ({
  key,
  bodies,
  positions,
  normals: new Float32Array(positions.length),
  indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
  emphasized,
});

function host(bodies: BodyData[], themeKey = themeKeys[0], mode: Mode = "light") {
  const { state, host: h } = testHost({ bodies, style: styleFromTheme(themeKey, mode) });
  return { state, h };
}

// What the part draws, told apart by its order: the thick lines (22), the veils (23) and the stripes (24).
const drawnAt = (groups: readonly (THREE.Object3D | undefined)[], order: number): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  for (const g of groups) g?.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.renderOrder === order) out.push(o as THREE.Mesh); });
  return out;
};
type Part = ReturnType<typeof createVolumesPart>;
const veils = (p: Part): THREE.Mesh[] => drawnAt([p.group, p.cutGroup], 23);
const stripes = (p: Part): THREE.Mesh[] => drawnAt([p.group, p.cutGroup], 24);
const basic = (m: THREE.Mesh): THREE.MeshBasicNodeMaterial => m.material as THREE.MeshBasicNodeMaterial;
/** The opacity of the stripes as the shader gets it: the two ends of the mix of its opacity node. */
const strength = (m: THREE.Mesh): { ground: number; stripe: number } => {
  const mix = basic(m).opacityNode as unknown as { aNode: { value: number }; bNode: { value: number } };
  return { ground: mix.aNode.value, stripe: mix.bNode.value };
};
const colourOfStripes = (m: THREE.Mesh): string => `#${(basic(m).colorNode as unknown as { value: THREE.Color }).value.getHexString()}`;

describe("the helpers", () => {
  it("cut the edge polylines of a body into segments", () => {
    const segments = edgeSegments(box("b1").edges);
    expect(segments.length).toBe(4 * 6);
    expect(Array.from(segments.slice(0, 6))).toEqual([0, 0, 0, 1, 0, 0]);
    expect(edgeSegments(undefined).length).toBe(0);
  });

  it("space the stripes by the size of the overlap, never closer than a few hundredths of a millimetre", () => {
    expect(stripePeriod(Float32Array.from([0, 0, 0, 70, 1, 1]))).toBeCloseTo(10);
    expect(stripePeriod(Float32Array.from([0, 0, 0, 0.0001, 0, 0]))).toBeCloseTo(0.05);
    expect(stripePeriod(new Float32Array(0))).toBe(1);
  });
});

describe("the overlap part", () => {
  it("draws nothing for no content, and for content one stripe mesh per overlap with a veil over each body that takes part", () => {
    const { h } = host([box("b1"), box("b2"), box("b3")]);
    const part = createVolumesPart(h);
    expect(part.info()).toEqual({});
    part.set([volume("a:b1|b2", ["b1", "b2"]), volume("a:b1|b3", ["b1", "b3"])]);
    expect(part.info()).toMatchObject({ volumes: 2, triangles: 4, emphasized: 0, veils: 3, outlineSegments: 0 });
    part.set([]);
    expect(part.info()).toEqual({});
    expect(part.group.children).toHaveLength(0);
    part.dispose();
  });

  it("gives the bodies of the chosen pair the edge lines of the selection, and only those", () => {
    const { h } = host([box("b1"), box("b2"), box("b3")]);
    const part = createVolumesPart(h);
    part.set([volume("a:b1|b2", ["b1", "b2"], true), volume("a:b1|b3", ["b1", "b3"])]);
    expect(part.info()).toMatchObject({ emphasized: 1, veils: 3, outlineSegments: 8 });
    part.set([volume("a:b1|b2", ["b1", "b2"]), volume("a:b1|b3", ["b1", "b3"], true)]);
    expect(part.info()).toMatchObject({ emphasized: 1, outlineSegments: 8 });
    part.set([volume("a:b1|b2", ["b1", "b2"]), volume("a:b1|b3", ["b1", "b3"])]);
    expect(part.info()).toMatchObject({ emphasized: 0, outlineSegments: 0 });
    part.dispose();
  });

  it("keeps the mesh of an overlap whose buffers are the same and draws it stronger when its pair is chosen; other buffers are another mesh", () => {
    const { h } = host([box("b1"), box("b2")]);
    const part = createVolumesPart(h);
    const first = volume("a:b1|b2", ["b1", "b2"]);
    part.set([first]);
    const [mesh] = stripes(part);
    expect(strength(mesh!)).toEqual(STRIPE_LOOK.rest);
    part.set([{ ...first, emphasized: true }]);
    expect(stripes(part)).toEqual([mesh]);
    expect(strength(mesh!)).toEqual(STRIPE_LOOK.chosen);
    expect(STRIPE_LOOK.chosen.ground).toBeGreaterThan(STRIPE_LOOK.rest.ground);
    let gone = false;
    mesh!.geometry.addEventListener("dispose", () => (gone = true));
    const other = Float32Array.from([0, 0, 0, 3, 0, 0, 0, 3, 0, 0, 0, 3]);
    part.set([volume("a:b1|b2", ["b1", "b2"], true, other)]);
    expect(stripes(part)).toHaveLength(1);
    expect(stripes(part)[0]).not.toBe(mesh);
    expect(stripes(part)[0]!.geometry.getAttribute("position").array).toBe(other);
    expect(gone).toBe(true);
    part.dispose();
  });

  it("makes the veils and lines again for a body that came or went, and keeps the ones that are still right", () => {
    const { h, state } = host([box("b1")]);
    const part = createVolumesPart(h);
    part.set([volume("a:b1|b2", ["b1", "b2"], true)]);
    // b2 is not there yet: only b1 is faded and outlined.
    expect(part.info()).toMatchObject({ veils: 1, outlineSegments: 4 });
    const [veil] = veils(part);
    part.bodiesChanged();
    expect(veils(part)).toEqual([veil]);
    state.bodies = [box("b1"), box("b2")];
    part.bodiesChanged();
    expect(part.info()).toMatchObject({ veils: 2, outlineSegments: 8 });
    part.dispose();
  });

  it("takes the colours from the theme: the error line colour for the overlap, the view colour for the veil, and again after a theme change", () => {
    const { h, state } = host([box("b1"), box("b2")]);
    const part = createVolumesPart(h);
    part.set([volume("a:b1|b2", ["b1", "b2"])]);
    const colours = () => ({ stripes: stripes(part).map(colourOfStripes), veils: veils(part).map((v) => `#${basic(v).color.getHexString()}`) });
    const wanted = () => ({ stripes: [state.style.lines.error.color.toLowerCase()], veils: [state.style.background, state.style.background].map((c) => c.toLowerCase()) });
    expect(colours()).toEqual(wanted());
    const light = wanted();
    state.style = styleFromTheme(themeKeys[1], "dark");
    part.restyle();
    expect(colours()).toEqual(wanted());
    expect(wanted()).not.toEqual(light);
    part.dispose();
  });
});

/** A closed cube from 0 to `size`, every triangle with corners of its own, as the engine sends an overlap. */
function cube(size: number): Pick<AnalysisVolume, "positions" | "normals" | "indices"> {
  const g = new THREE.BoxGeometry(size, size, size).toNonIndexed();
  const positions = Float32Array.from(g.getAttribute("position").array, (v) => v + size / 2);
  return { positions, normals: Float32Array.from(g.getAttribute("normal").array), indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i) };
}
const PLANE: CutPlane = { point: [0, 0, 4], normal: [0, 0, 1] };

describe("the overlap under a section", () => {
  const overlap = (key: string, bodies: [string, string]): AnalysisVolume => ({ key, bodies, ...cube(10), emphasized: false });

  it("is cut as soon as one of its bodies is, and the veils and lines go with their own body", () => {
    const { h, state } = host([box("a1"), box("a2"), box("b1")]);
    const part = createVolumesPart(h);
    const emphasized = { ...overlap("x:a1|b1", ["a1", "b1"]), emphasized: true };
    part.set([emphasized, overlap("x:b1|b2", ["b1", "b2"])]);
    const under = (g: THREE.Object3D | undefined, order: number) => drawnAt([g], order).length;
    expect([under(part.group, 24), under(part.cutGroup, 24)]).toEqual([2, 0]);
    // A section of one component: it cuts a1 and a2 and leaves b1 alone.
    Object.assign(state, { plane: PLANE, cut: ["a1", "a2"] });
    part.shownChanged();
    // The first overlap is cut; its closed end and the second one are not.
    expect([under(part.cutGroup, 24), under(part.group, 24)]).toEqual([1, 2]);
    expect([under(part.cutGroup, 23), under(part.group, 23)]).toEqual([1, 1]);
    expect([under(part.cutGroup, 22), under(part.group, 22)]).toEqual([1, 1]);
    state.plane = null;
    part.shownChanged();
    expect([under(part.group, 24), under(part.cutGroup, 24), under(part.cutGroup, 23), under(part.cutGroup, 22)]).toEqual([2, 0, 0, 0]);
    part.dispose();
  });

  it("is closed at the plane with the area that is cut out of it, in its own stripes, seen from the hidden side", () => {
    const { h, state } = host([box("a"), box("b")]);
    Object.assign(state, { plane: PLANE, cut: ["a", "b"] });
    const part = createVolumesPart(h);
    part.set([overlap("x", ["a", "b"])]);
    const [end] = drawnAt([part.group], 24), [mesh] = drawnAt([part.cutGroup], 24);
    expect(end!.material).toBe(mesh!.material);
    expect(end!.position).toEqual(mesh!.position);
    const p = end!.geometry.getAttribute("position").array as Float32Array;
    let area = 0;
    for (let i = 0; i < p.length; i += 9) {
      expect([p[i + 2], p[i + 5], p[i + 8]].every((z) => Math.abs(z! - 4) < 1e-5)).toBe(true);
      // Counter-clockwise seen from +Z, the side the section hides.
      const double = (p[i + 3]! - p[i]!) * (p[i + 7]! - p[i + 1]!) - (p[i + 6]! - p[i]!) * (p[i + 4]! - p[i + 1]!);
      expect(double).toBeGreaterThan(0);
      area += double / 2;
    }
    expect(area).toBeCloseTo(100, 2);
    expect(part.info()).toMatchObject({ cut: 1, endTriangles: p.length / 9 });
    // Another place of the plane: another end. One beside the overlap: none.
    state.plane = { point: [0, 0, 20], normal: [0, 0, 1] };
    part.shownChanged();
    expect(part.info()).toMatchObject({ cut: 1, endTriangles: 0 });
    part.dispose();
    expect(part.group.children).toHaveLength(0);
  });

  it("has its end where it belongs far from the origin: relative to the anchor of its own buffers", () => {
    const near = cube(10);
    const far = { ...near, positions: near.positions.map((v, i) => (i % 3 === 0 ? v + 50_000 : v)) };
    const p = volumeEnd(far, boundsOfXyz(far.positions), PLANE, [50_005, 0, 0]);
    expect(Math.min(...p.filter((_, i) => i % 3 === 0))).toBeCloseTo(-5, 2);
    expect(Math.max(...p.filter((_, i) => i % 3 === 0))).toBeCloseTo(5, 2);
  });
});

describe("the veil over a body that takes part", () => {
  it("is there only where its faces are, and as faint as a translucent body; the stripes stay in every style", () => {
    const { h, state } = host([box("b1"), box("b2")]);
    const part = createVolumesPart(h);
    part.set([volume("x", ["b1", "b2"])]);
    const opacity = (share: number) => linearAlpha(state.style.background, state.style.body.top, share);
    expect(veils(part).map((v) => [v.visible, basic(v).opacity])).toEqual([[true, opacity(VEIL_SHARE)], [true, opacity(VEIL_SHARE)]]);
    state.opacity = { b2: 0.4 };
    part.shownChanged();
    expect(basic(veils(part)[1]!).opacity).toBeCloseTo(opacity(VEIL_SHARE * 0.4), 12);
    expect(basic(veils(part)[1]!).opacity).toBeLessThan(basic(veils(part)[0]!).opacity);
    // A wireframe, or the see-through look.
    state.opacity = { b1: 0, b2: 0 };
    part.shownChanged();
    expect(veils(part).map((v) => v.visible)).toEqual([false, false]);
    expect(part.info()).toMatchObject({ veils: 0, volumes: 1 });
    expect(stripes(part).every((m) => m.visible)).toBe(true);
    // One that is made while nothing is shaded is not shown either.
    state.bodies = [box("b1"), box("b2")];
    part.bodiesChanged();
    expect(part.info()).toMatchObject({ veils: 0 });
    part.dispose();
  });
});
