// The look of glass and clear plastic in the 3D view: how much a surface reflects, the room it reflects, how the matter tints what lies behind, and
// which faces of a body are its cut edges. Pure functions and numbers, tested in Node; three-glass.ts computes the same on the GPU.
//
// A pane is drawn with both of its surfaces over what lies behind it, in linear light:
//   shown = (behind + light) * through
// `through` is what the surface lets pass, channel by channel, so the matter tints what lies behind by multiplication: black stays black and white takes on the
// faint colour of the glass. `light` is what comes on top: the reflection, the milk of a matt surface and the light in a cut edge. One draw call can blend
// exactly this (three-glass.ts), so a tint per channel needs no further pass. Nothing is refracted: what lies behind stays sharp and in its place.
//
// The room is made of numbers (no picture): a dim hall with tall light panels around the part and a window above it. It stands still in the world, so the
// lights wander over a pane when the view turns, and it has a size, so a flat pane shows a part of the room and not one single value, also in a parallel
// projection. Like every appearance, glass looks the same in all themes.
import type { GlassKind } from "../materials/glass.ts";
import type { Bounds, Vec3 } from "./math.ts";
import { buildMeshTree, rayTree } from "./mesh-tree.ts";
import { rayMesh } from "./picking.ts";
import type { XyzArray } from "./render-origin.ts";

/** One tall light panel: the direction of its middle (degrees round the vertical axis), half its width and its lower and upper end as tangents, its light. */
export interface LightPanel {
  azimuth: number;
  halfWidth: number;
  low: number;
  high: number;
  light: number;
}

export const GLASS_ROOM = {
  /** The walls stand this many radii of the model away from its middle. */
  distance: 2.2,
  /** The light of the hall itself: floor and ceiling. */
  floor: 0.1,
  ceiling: 0.34,
  /** The panels lean: this much sideways per unit of height. */
  lean: 0.28,
  /** The light at the foot of a panel, as a share of the one at its top: it hangs from the ceiling. */
  foot: 0.35,
  /** Width of the soft edge of a light, as a tangent. */
  edge: 0.022,
  /** The wide panels; the only ones on the lowest graphics quality. Their places are uneven, so that no two views of a part look the same. */
  panels: [
    { azimuth: 8, halfWidth: 0.13, low: -0.95, high: 0.9, light: 2.1 },
    { azimuth: 66, halfWidth: 0.1, low: -0.95, high: 0.9, light: 1.9 },
    { azimuth: 129, halfWidth: 0.14, low: -0.95, high: 0.9, light: 2.1 },
    { azimuth: 188, halfWidth: 0.12, low: -0.95, high: 0.9, light: 2.1 },
    { azimuth: 247, halfWidth: 0.14, low: -0.95, high: 0.9, light: 1.9 },
    { azimuth: 306, halfWidth: 0.1, low: -0.95, high: 0.9, light: 2.1 },
  ] as readonly LightPanel[],
  /** A narrow panel beside each wide one: the double line of light that shows a polished surface at first sight. */
  strips: [
    { azimuth: 20, halfWidth: 0.028, low: -0.95, high: 0.9, light: 2 },
    { azimuth: 76, halfWidth: 0.026, low: -0.95, high: 0.9, light: 1.8 },
    { azimuth: 141, halfWidth: 0.03, low: -0.95, high: 0.9, light: 2 },
    { azimuth: 177, halfWidth: 0.028, low: -0.95, high: 0.9, light: 2 },
    { azimuth: 259, halfWidth: 0.03, low: -0.95, high: 0.9, light: 1.8 },
    { azimuth: 296, halfWidth: 0.026, low: -0.95, high: 0.9, light: 2 },
  ] as readonly LightPanel[],
  /** The window above: half its sides as tangents, half the width of its bars, its light. */
  window: { halfX: 0.75, halfY: 0.5, bar: 0.03, light: 2.1 },
} as const;

export const GLASS = {
  /**
   * What a surface reflects when it is looked at straight and along it. Glass and acrylic (refractive index 1.5) reflect 0.04 and 1: a little more at the
   * first end shows the lights on a white part too, and the second end is held back so that what lies behind stays in sight at every angle.
   */
  reflectance: 0.045,
  grazing: 0.4,
  /** How late the second end takes over (5 in Schlick's approximation; a lower number shows the mirror at the angles a part is mostly seen at). */
  steep: 4,
  /** Bright reflections are rolled off: r becomes r / (1 + rollOff * r). */
  rollOff: 1.6,
  /** The inner surface of a pane reflects this share of the outer one: the light passes the matter twice. */
  inner: 0.5,
  /** From the first to the second opacity of a body the matter turns from clear to solid (its plain lit colour). */
  milk: [0.35, 0.95] as const,
  /** From the first to the second roughness a surface turns from polished to frosted, and how much of it is then milk. */
  frost: [0.2, 0.6] as const,
  frostMilk: 0.62,
  /** The cut edge: its colour (linear, times the colour of the appearance) and how much of it covers what lies behind. */
  edge: {
    glass: { color: [0.1, 0.34, 0.26] as Vec3, cover: 0.62 },
    acrylic: { color: [0.86, 0.95, 1] as Vec3, cover: 0.5 },
  } satisfies Record<GlassKind, { color: Vec3; cover: number }>,
  /** How far the hue of a cut edge goes: what lies behind it and the light in it take on this much of it (they can only be coloured together). */
  edgeHue: 0.55,
  /** The closed cut of a section through glass is at least this opaque: it shows massive matter. */
  cut: 0.5,
  /** The shadow on the ground: what a surface lets through counts this many times (a pane that takes nothing away would float), and this much of a cut edge is in it. */
  shadow: { strength: 2, edge: 0.25 },
} as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const smooth = (from: number, to: number, v: number): number => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The share of the light a surface reflects; `facing` is the cosine between its normal and the direction to the eye (1 = looked at straight). */
export function fresnel(facing: number): number {
  return mix(GLASS.reflectance, GLASS.grazing, (1 - clamp01(facing)) ** GLASS.steep);
}

/** The light of a reflection, rolled off where it is bright. */
export const rolledOff = (light: number): number => light / (1 + GLASS.rollOff * light);

/** How matt the surface is, 0 polished to 1 frosted. */
export const frostOf = (roughness: number): number => smooth(GLASS.frost[0], GLASS.frost[1], roughness);

/** How much of the matter is milk (its plain lit colour covers what lies behind), by the opacity of the body and the roughness of the surface. */
export function milkOf(opacity: number, roughness: number): number {
  const solid = opacity * smooth(GLASS.milk[0], GLASS.milk[1], opacity);
  return 1 - (1 - solid) * (1 - frostOf(roughness) * GLASS.frostMilk);
}

/** The width of the soft edge of a light in a reflection: a matt surface smears it. */
export const softEdge = (roughness: number): number => GLASS_ROOM.edge + roughness * 0.12 + frostOf(roughness) * 0.9;

/** The direction of a panel's middle in the plane of the floor. */
export const panelDirection = (p: LightPanel): readonly [number, number] => [Math.cos((p.azimuth * Math.PI) / 180), Math.sin((p.azimuth * Math.PI) / 180)];

/** The light that comes from `direction` (world, Z up, need not be a unit vector) in the glass room. `edge`: softEdge. `simple`: the wide panels alone. */
export function roomLight(direction: Vec3, edge: number, simple = false): number {
  const r = GLASS_ROOM;
  const n = Math.hypot(...direction) || 1;
  const [x, y, z] = [direction[0] / n, direction[1] / n, direction[2] / n];
  const flat = Math.max(Math.hypot(x, y), 1e-3);
  const rise = z / flat;
  let light = mix(r.floor, r.ceiling, smooth(-0.7, 0.7, z));
  const band = (v: number, half: number): number => smooth(-edge, edge, half - Math.abs(v));
  for (const p of simple ? r.panels : [...r.panels, ...r.strips]) {
    const [cx, cy] = panelDirection(p);
    const ahead = (x * cx + y * cy) / flat;
    if (ahead <= 0) continue;
    const side = (y * cx - x * cy) / flat / Math.max(ahead, 0.05) + rise * r.lean;
    const middle = (p.high + p.low) / 2;
    light += p.light * band(side, p.halfWidth) * band(rise - middle, (p.high - p.low) / 2) * mix(GLASS_ROOM.foot, 1, smooth(p.low, p.high, rise));
  }
  if (!simple && z > 0.05) {
    const u = x / z, v = y / z;
    const bars = (1 - band(u, r.window.bar)) * (1 - band(v, r.window.bar));
    light += r.window.light * band(u, r.window.halfX) * band(v, r.window.halfY) * bars;
  }
  return light;
}

/** What one surface of a pane does to a colour behind it, in linear light: (behind + light) * through. */
export interface GlassShade {
  /** The share of what lies behind that still shows, per channel. */
  through: Vec3;
  /** The light on top, as it would shine from behind the surface. */
  light: number;
}

/** A colour behind one surface of glass, as it is seen through it. */
export const throughGlass = (s: GlassShade, behind: Vec3): Vec3 => s.through.map((t, i) => t * (behind[i]! + s.light)) as unknown as Vec3;

export interface GlassSurface {
  /** Colour of the appearance, linear. */
  color: Vec3;
  kind: GlassKind;
  roughness: number;
  /** Opacity the body is drawn with. */
  opacity: number;
  /** 0 = a face of the pane, 1 = a cut edge (edgeShares). */
  edge: number;
  /** Cosine between the normal and the direction to the eye; negative: the surface is seen from inside the matter. */
  facing: number;
  /** The light the surface mirrors (roomLight). */
  light: number;
  /** The colour the matter would have as a plain lit body, linear. */
  lit: Vec3;
}

const mean = (c: Vec3): number => (c[0] + c[1] + c[2]) / 3;
/** The share of every channel against the mean of the colour; grey for black. */
const hueOf = (c: Vec3): Vec3 => {
  const m = mean(c);
  return m > 1e-4 ? [c[0] / m, c[1] / m, c[2] / m] : [1, 1, 1];
};
/** `through` is never taken for less than this when light is worked out from it. */
export const LEAST_THROUGH = 1e-3;

/** One surface of glass, the same formula as the shader (three-glass.ts). */
export function glassShade(s: GlassSurface): GlassShade {
  const facing = Math.min(1, Math.abs(s.facing));
  const milk = milkOf(s.opacity, s.roughness);
  const look = GLASS.edge[s.kind];
  const cover = s.edge * look.cover;
  const reflected = fresnel(facing) * (s.facing < 0 ? GLASS.inner : 1);
  const pass = (1 - milk) * (1 - cover) * (1 - reflected);
  // Where the surface has a colour of its own, what shows through takes on its hue: the plain lit colour with the milk, the colour of the glass at a cut edge.
  const edge: Vec3 = [look.color[0] * s.color[0], look.color[1] * s.color[1], look.color[2] * s.color[2]];
  const litHue = hueOf(s.lit), edgeHue = hueOf(edge);
  const tinted = s.color.map((c, i) => mix(1, c, s.opacity) * mix(1, litHue[i]!, milk) * mix(1, edgeHue[i]!, s.edge * GLASS.edgeHue) * pass) as unknown as Vec3;
  const matter = mix(mean(s.lit) * milk, mean(edge), cover) * (1 - reflected);
  const mirrored = rolledOff(reflected * s.light);
  const middle = Math.max(mean(tinted), LEAST_THROUGH);
  // A reflection has the colour of the light, not of the glass: the more of it there is, the less hue is left. A cut edge keeps its hue.
  const grey = (mirrored / (mirrored + middle)) * (1 - s.edge);
  return { through: tinted.map((t) => mix(t, middle, grey)) as unknown as Vec3, light: (matter + mirrored) / middle };
}

/** The share of the light of the ground shadow one surface of a body takes away: on its faces and on its cut edges. */
export interface GlassShadow {
  face: number;
  edge: number;
}

/** The shadow a body of glass throws: faint where it is clear, dark where it is tinted, milky or frosted, a little darker along its cut edges. */
export function glassShadow(s: Pick<GlassSurface, "color" | "kind" | "roughness" | "opacity">): GlassShadow {
  // The shadow has no colour: the channel the matter lets pass least of counts.
  const clear = Math.min(...s.color.map((c) => mix(1, c, s.opacity))) * (1 - milkOf(s.opacity, s.roughness)) * (1 - fresnel(1));
  const taken = (edge: number): number => 1 - (clear * (1 - edge * GLASS.edge[s.kind].cover)) ** GLASS.shadow.strength;
  return { face: taken(0), edge: taken(GLASS.shadow.edge) };
}

// --- cut edges ------------------------------------------------------------------------------------------------------------------

/** A face is a cut edge when the matter behind it is this many times as deep as the body's wall: from the first (not) to the second (fully). */
const EDGE_DEPTH = [2, 4] as const;
/** The depth behind a face is the middle one of this many rays. */
const RAYS_PER_FACE = 5;
/** Only the largest faces are measured in a body with very many; the others count as faces of the pane. */
const MAX_FACES = 1500;
/** A mesh from this many triangles on is searched through a tree; one above the second number is not measured. */
const TREE_FROM = 2000;
const MAX_TRIANGLES = 400_000;

/**
 * How much of a cut edge every vertex of a body lies on, 0 to 1. Looking into the edge of a pane one looks along the whole pane, and the colour of the
 * matter adds up: that is what makes the edge of clear glass green. The depth of the matter behind a face is measured with rays from the face into the
 * body; the body's wall is the depth behind most of its surface. A cube or a ball has no cut edge, a pane has its rim, a rod its two ends.
 */
export function edgeShares(positions: XyzArray, indices: Uint32Array, faceIds: ArrayLike<number>): Float32Array {
  const shares = new Float32Array(positions.length / 3);
  const triangles = Math.floor(indices.length / 3);
  if (triangles === 0 || triangles > MAX_TRIANGLES) return shares;
  const at = (i: number): Vec3 => {
    const o = indices[i]! * 3;
    return [positions[o]!, positions[o + 1]!, positions[o + 2]!];
  };
  const faces = new Map<number, { area: number; list: { t: number; area: number; normal: Vec3; middle: Vec3 }[] }>();
  for (let t = 0; t < triangles; t++) {
    const a = at(t * 3), b = at(t * 3 + 1), c = at(t * 3 + 2);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...n);
    if (!(length > 0)) continue;
    const face = faces.get(faceIds[t]!) ?? { area: 0, list: [] };
    faces.set(faceIds[t]!, face);
    face.area += length / 2;
    face.list.push({ t, area: length / 2, normal: [n[0] / length, n[1] / length, n[2] / length], middle: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3] });
  }
  let tree = null;
  if (triangles >= TREE_FROM) {
    const build = buildMeshTree(positions, indices);
    let step = build.next();
    while (!step.done) step = build.next();
    tree = step.value;
  }
  const measured: { id: number; area: number; depth: number }[] = [];
  for (const [id, face] of [...faces].sort((a, b) => b[1].area - a[1].area).slice(0, MAX_FACES)) {
    const depths: number[] = [];
    // Rays from the middles of triangles spread over the face, a trace inside the body.
    const step = Math.max(1, face.list.length / RAYS_PER_FACE);
    for (let k = 0; k < face.list.length && depths.length < RAYS_PER_FACE; k += step) {
      const { normal, middle } = face.list[Math.floor(k)]!;
      const start = Math.sqrt(face.area) * 1e-4;
      const ray = { origin: middle, dir: [-normal[0], -normal[1], -normal[2]] as Vec3 };
      const range = { from: start, to: Infinity };
      const hit = tree ? rayTree(tree, ray, range) : rayMesh(ray, positions, indices, range);
      if (hit) depths.push(hit.t);
    }
    if (depths.length === 0) continue;
    depths.sort((a, b) => a - b);
    measured.push({ id, area: face.area, depth: depths[depths.length >> 1]! });
  }
  if (measured.length === 0) return shares;
  // The wall: the depth behind half of the surface, the thin parts first.
  measured.sort((a, b) => a.depth - b.depth);
  const half = measured.reduce((sum, m) => sum + m.area, 0) / 2;
  let sum = 0;
  const wall = measured.find((m) => (sum += m.area) >= half)!.depth;
  const share = new Map(measured.map((m) => [m.id, smooth(EDGE_DEPTH[0], EDGE_DEPTH[1], m.depth / wall)]));
  for (let t = 0; t < triangles; t++) {
    const s = share.get(faceIds[t]!) ?? 0;
    if (s > 0) for (let c = 0; c < 3; c++) shares[indices[t * 3 + c]!] = s;
  }
  return shares;
}

const known = new WeakMap<Uint32Array, Float32Array>();

/** edgeShares of a mesh, worked out once while the mesh lives (several views show the same one). */
export function edgeSharesOf(mesh: { positions: XyzArray; indices: Uint32Array; faceIds: ArrayLike<number> }): Float32Array {
  let shares = known.get(mesh.indices);
  if (!shares) known.set(mesh.indices, (shares = edgeShares(mesh.positions, mesh.indices, mesh.faceIds)));
  return shares;
}

/** Where the glass room stands: around the middle of the bodies, as large as they are. */
export function roomOf(bodies: Bounds): { center: Vec3; radius: number } {
  const size = bodies.max.map((v, i) => v - bodies.min[i]!) as [number, number, number];
  if (!size.every((v) => Number.isFinite(v) && v >= 0)) return { center: [0, 0, 0], radius: 1 };
  return { center: bodies.min.map((v, i) => v + size[i]! / 2) as unknown as Vec3, radius: Math.max(Math.hypot(...size) / 2, 1e-3) };
}
