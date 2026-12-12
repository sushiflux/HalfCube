// The space two bodies share, seen through the bodies ("x-ray with hatching").
//
// What a kind gives (AnalysisContent.volumes, one AnalysisVolume per pair that overlaps):
//   key        names the overlap; one with the same key and the same buffers as before is kept and not uploaded again,
//   bodies     the two bodies that share it,
//   positions, normals, indices   the closed surface of the shared space, world mm,
//   emphasized the pair that is chosen in the list.
//
// What is drawn:
//   - the overlap itself, in the theme's error line colour, as diagonal stripes with a lighter fill between them. It is drawn over everything (no depth test), so a
//     place inside the bodies is seen from outside. The stripes keep their place on the shared space, whatever the camera does, and their distance follows the
//     size of the overlap. A chosen overlap is stronger.
//   - the bodies that take part, faded: a veil in the colour of the view over their faces (70 %), so the stripes read against a quiet ground. Their edges stay
//     as they are. The veil is there only where the faces are: not in the styles without faces, not in the see-through look, and as faint as a body that is
//     translucent itself.
//   - the bodies of the chosen overlap get the thick edge lines of the selection.
//   - under a section: an overlap is cut as soon as one of its two bodies is, and closed at the plane with the same stripes; veils and outlines go with their body.
// All colours and weights are the theme's (ViewportStyle); nothing here owns a colour.
import * as THREE from "three/webgpu";
import { abs, clamp, float, fract, fwidth, max, mix, positionLocal, uniform, vec3 } from "three/tsl";
import { sameBodyShape } from "./geometry.ts";
import { bodyDepthSlot, FACE_OFFSET_FACTOR, FACE_OFFSET_UNITS } from "./depth.ts";
import { hangIn, type AnalysisHost, type AnalysisPart } from "./analysis-part.ts";
import type { Bounds, Vec3 } from "./math.ts";
import { boundsOfXyz, rebase, xyzLike, type XyzArray } from "./render-origin.ts";
import { outlineOf, type CutPlane } from "./section-clip.ts";
import { linearAlpha } from "./sketch/band-colour.ts";
import { setDepthSlot } from "./three-depth-bias.ts";
import { LineLayer } from "./three-lines.ts";
import { REFLECT_PROPERTY } from "./three-quality.ts";
import type { AnalysisVolume, BodyData, BodyEdges } from "./types.ts";

/** Draw order: the veil over the faces, the stripes over the veil. The outline lines are opaque and come before all of them. */
const ORDER_OUTLINE = 22;
const ORDER_VEIL = 23;
const ORDER_STRIPES = 24;

/** How much of the colour of the view lies over the faces of the bodies that take part. */
export const VEIL_SHARE = 0.7;

/** The share of the stripes that is the stripe, and the opacities of stripe and ground, at rest and for the chosen overlap. */
const STRIPE_SHARE = 0.4;
export const STRIPE_LOOK = {
  rest: { stripe: 0.9, ground: 0.3 },
  chosen: { stripe: 1, ground: 0.55 },
} as const;

/** About this many stripes across the longest side of an overlap, never closer than this many mm (the shader smooths what a pixel cannot show). */
const STRIPES_ACROSS = 7;
const MIN_PERIOD_MM = 0.05;

/** The way the stripes run: across the diagonal of the model's axes, as unit vector. */
const STRIPE_DIRECTION = [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)] as const;

/** The distance between two stripes of an overlap with these positions (mm). */
export function stripePeriod(positions: ArrayLike<number>, b: Bounds = boundsOfXyz(positions)): number {
  const longest = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
  return Number.isFinite(longest) && longest > 0 ? Math.max(MIN_PERIOD_MM, longest / STRIPES_ACROSS) : 1;
}

/** The segments (x0 y0 z0 x1 y1 z1 each) of the edge polylines of a body. */
export function edgeSegments(edges: BodyEdges | undefined): XyzArray {
  if (!edges) return new Float32Array(0);
  let count = 0;
  for (let i = 0; i + 1 < edges.offsets.length; i++) count += Math.max(0, edges.offsets[i + 1]! - edges.offsets[i]! - 1);
  const out = xyzLike(edges.positions, count * 6);
  let n = 0;
  for (let i = 0; i + 1 < edges.offsets.length; i++) {
    for (let v = edges.offsets[i]!; v + 1 < edges.offsets[i + 1]!; v++) {
      for (let k = 0; k < 3; k++) out[n + k] = edges.positions[v * 3 + k]!;
      for (let k = 0; k < 3; k++) out[n + 3 + k] = edges.positions[(v + 1) * 3 + k]!;
      n += 6;
    }
  }
  return out;
}

type FloatNode = THREE.Node<"float">;
type Vec3Node = THREE.Node<"vec3">;

interface StripeUniforms {
  colour: THREE.UniformNode<"color", THREE.Color>;
  stripe: THREE.UniformNode<"float", number>;
  ground: THREE.UniformNode<"float", number>;
}

/**
 * The material of an overlap: unlit, the colour of the theme's error line, an opacity that is high on the stripes and low between them. `phase` is the place
 * of the mesh's own origin across the stripes (in stripes, within one), worked out in 64-bit arithmetic, so far from the model's origin the stripes do not jump.
 */
function stripeMaterial(period: number, phase: number): { material: THREE.MeshBasicNodeMaterial; uniforms: StripeUniforms } {
  const colour = uniform(new THREE.Color());
  const stripe = uniform(STRIPE_LOOK.rest.stripe);
  const ground = uniform(STRIPE_LOOK.rest.ground);
  const across = positionLocal.dot(vec3(STRIPE_DIRECTION[0], STRIPE_DIRECTION[1], STRIPE_DIRECTION[2])).div(period).add(phase) as FloatNode;
  // A triangle wave 0 .. 1 across one period; the stripe is the part below STRIPE_SHARE of it, smoothed over one pixel.
  const wave = abs(fract(across).sub(0.5)).mul(2) as FloatNode;
  const pixel = max(fwidth(across).mul(2), float(1e-6)) as FloatNode;
  const inside = clamp(float(STRIPE_SHARE).sub(wave).div(pixel).add(0.5), 0, 1) as FloatNode;
  // A pixel that covers many periods shows the average, not a pattern that flickers.
  const coverage = mix(inside, float(STRIPE_SHARE), clamp(pixel.sub(0.5).mul(2), 0, 1)) as FloatNode;
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.FrontSide });
  material.colorNode = colour as unknown as Vec3Node;
  material.opacityNode = mix(ground as unknown as FloatNode, stripe as unknown as FloatNode, coverage);
  (material as unknown as Record<string, number>)[REFLECT_PROPERTY] = 0;
  return { material, uniforms: { colour, stripe, ground } };
}

interface Drawn {
  item: AnalysisVolume;
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshBasicNodeMaterial;
  readonly uniforms: StripeUniforms;
  readonly triangles: number;
  readonly bounds: Bounds;
  /** Where the buffers have their origin (render-origin.ts); the closed cut has the same, so the stripes run on over it. */
  readonly anchor: Vec3;
  /** What closes the overlap at the plane it was made for; null while no section cuts it. */
  end: { readonly plane: CutPlane; readonly mesh: THREE.Mesh; readonly geometry: THREE.BufferGeometry; readonly triangles: number } | null;
}

/**
 * The area the plane cuts out of an overlap, as corners relative to `anchor`, three per triangle: they turn so that the front looks to the hidden side, the side
 * the cut is looked at from. Empty where the plane misses the overlap.
 */
export function volumeEnd(volume: Pick<AnalysisVolume, "positions" | "indices">, bounds: Bounds, plane: CutPlane, anchor: Vec3): Float32Array {
  const outline = outlineOf(volume, bounds, plane, true);
  if (!outline) return new Float32Array(0);
  const { fill, u, v } = outline;
  const out = new Float32Array((fill.length / 2) * 3);
  for (let i = 0; i < fill.length / 2; i++) {
    for (let k = 0; k < 3; k++) out[i * 3 + k] = outline.anchor[k]! - anchor[k]! + u[k]! * fill[i * 2]! + v[k]! * fill[i * 2 + 1]!;
  }
  return out;
}

interface Veil {
  readonly data: BodyData;
  readonly slot: number;
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshBasicNodeMaterial;
}

interface Outline {
  readonly data: BodyData;
  readonly slot: number;
  readonly layer: LineLayer;
}

export function createVolumesPart(host: AnalysisHost): AnalysisPart<AnalysisVolume> {
  const group = new THREE.Group();
  const cutGroup = new THREE.Group();
  let drawn: Drawn[] = [];
  let veils = new Map<string, Veil>();
  let outlines = new Map<string, Outline>();

  const slotOf = (id: string): number => bodyDepthSlot(Math.max(0, host.bodyIndex(id)));
  const bodyData = (id: string): BodyData | undefined => host.bodies().find((b) => b.id === id);

  const homeOf = (bodies: readonly string[]): THREE.Group => (bodies.some((id) => host.isCut(id)) ? cutGroup : group);

  const colourOf = (): THREE.Color => new THREE.Color(host.style().lines.error.color);
  const look = (d: Drawn): void => {
    const l = d.item.emphasized ? STRIPE_LOOK.chosen : STRIPE_LOOK.rest;
    d.uniforms.stripe.value = l.stripe;
    d.uniforms.ground.value = l.ground;
    d.uniforms.colour.value.copy(colourOf());
  };

  const make = (item: AnalysisVolume): Drawn => {
    const geometry = new THREE.BufferGeometry();
    const local = rebase(item.positions);
    geometry.setAttribute("position", new THREE.BufferAttribute(local.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(item.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(item.indices, 1));
    const bounds = boundsOfXyz(item.positions);
    const period = stripePeriod(item.positions, bounds);
    // Where the mesh's origin lies across the stripes, in whole periods removed: the 64-bit number is reduced before the GPU sees it.
    const across = (local.anchor[0] * STRIPE_DIRECTION[0] + local.anchor[1] * STRIPE_DIRECTION[1] + local.anchor[2] * STRIPE_DIRECTION[2]) / period;
    const { material, uniforms } = stripeMaterial(period, across - Math.floor(across));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(local.anchor[0], local.anchor[1], local.anchor[2]);
    mesh.frustumCulled = false;
    mesh.renderOrder = ORDER_STRIPES;
    const d: Drawn = { item, mesh, geometry, material, uniforms, triangles: item.indices.length / 3, bounds, anchor: local.anchor, end: null };
    look(d);
    place(d);
    return d;
  };

  const dropEnd = (d: Drawn): void => {
    d.end?.mesh.removeFromParent();
    d.end?.geometry.dispose();
    d.end = null;
  };

  /** Puts an overlap where it is cut or not, and closes it at the plane. The closed cut itself lies on the plane, so nothing may clip it. */
  function place(d: Drawn): void {
    const home = homeOf(d.item.bodies);
    hangIn(home, d.mesh);
    const plane = home === cutGroup ? host.cut() : null;
    if (d.end?.plane === plane) return;
    dropEnd(d);
    if (!plane) return;
    const positions = volumeEnd(d.item, d.bounds, plane, d.anchor);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mesh = new THREE.Mesh(geometry, d.material);
    mesh.position.set(d.anchor[0], d.anchor[1], d.anchor[2]);
    mesh.frustumCulled = false;
    mesh.renderOrder = ORDER_STRIPES;
    mesh.visible = positions.length > 0;
    group.add(mesh);
    d.end = { plane, mesh, geometry, triangles: positions.length / 9 };
  }

  const dropDrawn = (d: Drawn): void => {
    dropEnd(d);
    d.mesh.removeFromParent();
    d.geometry.dispose();
    d.material.dispose();
  };

  // ---- the faded bodies and the outline of the chosen pair ------------------------------------------------------------------------
  /** The veil covers the faces of the body as they are drawn now: nothing where there are none, less over a translucent body. */
  const styleVeil = (v: Veil): void => {
    const style = host.style();
    const opacity = host.faceOpacity(v.data.id);
    v.mesh.visible = opacity > 0;
    v.material.color.set(style.background);
    v.material.opacity = linearAlpha(style.background, style.body.top, VEIL_SHARE * opacity);
    setDepthSlot(v.material, v.slot, host.reversedDepth());
  };

  const makeVeil = (data: BodyData): Veil => {
    const geometry = new THREE.BufferGeometry();
    const local = rebase(data.positions);
    geometry.setAttribute("position", new THREE.BufferAttribute(local.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.FrontSide });
    // It lies where the faces it covers lie, a step nearer, so the edges of the body (nearer still) are not faded.
    material.polygonOffset = true;
    material.polygonOffsetFactor = FACE_OFFSET_FACTOR - 1;
    material.polygonOffsetUnits = FACE_OFFSET_UNITS - 1;
    (material as unknown as Record<string, number>)[REFLECT_PROPERTY] = 0;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(local.anchor[0], local.anchor[1], local.anchor[2]);
    mesh.frustumCulled = false;
    mesh.renderOrder = ORDER_VEIL;
    homeOf([data.id]).add(mesh);
    const veil: Veil = { data, slot: slotOf(data.id), mesh, geometry, material };
    styleVeil(veil);
    return veil;
  };

  const dropVeil = (v: Veil): void => {
    v.mesh.removeFromParent();
    v.geometry.dispose();
    v.material.dispose();
  };

  const makeOutline = (data: BodyData): Outline => {
    const slot = slotOf(data.id);
    const layer = new LineLayer({ positions: edgeSegments(data.edges) }, { renderOrder: ORDER_OUTLINE, polygonOffset: true, depthSlot: slot });
    layer.setReversedDepth(host.reversedDepth());
    layer.applyStyle(host.style().lines.selection);
    homeOf([data.id]).add(layer.group);
    return { data, slot, layer };
  };

  const dropOutline = (o: Outline): void => {
    o.layer.group.removeFromParent();
    o.layer.dispose();
  };

  /** Makes the veils and outlines match the overlaps and the bodies that are there now; one that is still right is kept. */
  const syncBodies = (): void => {
    const faded = new Set(drawn.flatMap((d) => d.item.bodies));
    const marked = new Set(drawn.filter((d) => d.item.emphasized).flatMap((d) => d.item.bodies));
    const nextVeils = new Map<string, Veil>();
    for (const id of faded) {
      const data = bodyData(id);
      if (!data) continue;
      const known = veils.get(id);
      if (known && sameBodyShape(known.data, data) && known.slot === slotOf(id)) {
        nextVeils.set(id, known);
        veils.delete(id);
      } else nextVeils.set(id, makeVeil(data));
    }
    for (const v of veils.values()) dropVeil(v);
    veils = nextVeils;
    const nextOutlines = new Map<string, Outline>();
    for (const id of marked) {
      const data = bodyData(id);
      if (!data) continue;
      const known = outlines.get(id);
      if (known && sameBodyShape(known.data, data) && known.slot === slotOf(id)) {
        nextOutlines.set(id, known);
        outlines.delete(id);
      } else nextOutlines.set(id, makeOutline(data));
    }
    for (const o of outlines.values()) dropOutline(o);
    outlines = nextOutlines;
  };

  const clear = (): void => {
    for (const d of drawn) dropDrawn(d);
    drawn = [];
    for (const v of veils.values()) dropVeil(v);
    for (const o of outlines.values()) dropOutline(o);
    veils = new Map();
    outlines = new Map();
  };

  return {
    group,
    cutGroup,
    set(content) {
      // An overlap with the same key and the very same buffers stays as it is; only its emphasis may differ.
      const before = new Map(drawn.map((d) => [d.item.key, d]));
      const next: Drawn[] = [];
      for (const item of content) {
        const known = before.get(item.key);
        if (known && known.item.positions === item.positions && known.item.indices === item.indices && known.item.normals === item.normals) {
          before.delete(item.key);
          known.item = item;
          look(known);
          place(known);
          next.push(known);
        } else next.push(make(item));
      }
      for (const d of before.values()) dropDrawn(d);
      drawn = next;
      syncBodies();
    },
    restyle() {
      const style = host.style();
      for (const d of drawn) look(d);
      for (const v of veils.values()) styleVeil(v);
      for (const o of outlines.values()) {
        o.layer.setReversedDepth(host.reversedDepth());
        o.layer.applyStyle(style.lines.selection);
      }
    },
    bodiesChanged() {
      // A body that came, went, changed or moved in the list: the veils and outlines are made for the bodies as they are now.
      syncBodies();
    },
    shownChanged() {
      for (const d of drawn) place(d);
      for (const [id, v] of veils) {
        hangIn(homeOf([id]), v.mesh);
        styleVeil(v);
      }
      for (const [id, o] of outlines) hangIn(homeOf([id]), o.layer.group);
    },
    updateFrame: () => undefined,
    info(): Record<string, number> {
      if (drawn.length === 0) return {};
      return {
        volumes: drawn.length,
        triangles: drawn.reduce((n, d) => n + d.triangles, 0),
        emphasized: drawn.filter((d) => d.item.emphasized).length,
        veils: [...veils.values()].filter((v) => v.mesh.visible).length,
        cut: drawn.filter((d) => d.end !== null).length,
        endTriangles: drawn.reduce((n, d) => n + (d.end?.triangles ?? 0), 0),
        outlineSegments: [...outlines.values()].reduce((n, o) => n + o.layer.segmentCount, 0),
      };
    },
    dispose() {
      clear();
      group.removeFromParent();
      cutGroup.removeFromParent();
    },
  };
}
