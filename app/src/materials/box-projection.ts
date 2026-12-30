// Where the pictures of a surface lie on a body. A CAD body has no picture coordinates of its own, so a picture is laid on from the six directions of a box in
// the coordinates of the body: the pattern belongs to the part, stays on it when the part is moved or used at several places, and keeps its size in mm.
//
// The formula is written once, over an arithmetic: with numbers it is tested in Node, with shader nodes it draws the 3D view (viewport/three-surface.ts). The
// picture program builds the same formula from its own nodes (render/src/box_projection.cpp); BOX_BLEND_PERCENT comes from the protocol both sides are
// generated from.
//
// The rules. Seen from outside, every side shows the picture upright and never mirrored: on the four upright sides the upper edge of the picture points to +Z,
// on the top and the bottom to +Y. The picture starts with its lower left corner at the origin of the body and is turned counter-clockwise as seen from outside.
// Between two sides the pictures are blended in a narrow band. The band does not lie at 45 degrees: a chamfer of 45 degrees would show both pictures over each other.
import { BOX_BLEND_PERCENT } from "../render/generated/protocol.ts";

/** Width of the band in which two sides are blended, as a share of the largest part of the normal. */
export const BOX_BLEND = BOX_BLEND_PERCENT / 100;
/** How much the sides X, Y and Z count: Z before X before Y, each by just so much that a face at 45 degrees shows one side alone. */
export const BOX_RANK: readonly [number, number, number] = [1 - BOX_BLEND, (1 - BOX_BLEND) ** 2, 1];

export interface Arithmetic<S> {
  num: (v: number) => S;
  add: (a: S, b: S) => S;
  sub: (a: S, b: S) => S;
  mul: (a: S, b: S) => S;
  div: (a: S, b: S) => S;
  max: (a: S, b: S) => S;
  abs: (a: S) => S;
  /** -1, 0 or 1. */
  sign: (a: S) => S;
}

export type Triple<S> = readonly [S, S, S];

/** How the picture lies: cosine and sine of its turn, and tiles per length across and up. */
export interface Tiling<S> {
  cos: S;
  sin: S;
  across: S;
  up: S;
}

/** What one of the three pairs of sides shows: its share of the colour, and the place in the picture in tiles (0,0 its lower left, 1,1 its upper right corner). */
export interface BoxSide<S> {
  weight: S;
  u: S;
  v: S;
}

/** The tiling of a texture in tiles per mm. */
export function tilingOf(t: { tileWidth: number; tileHeight: number; rotation: number }): Tiling<number> {
  const angle = (t.rotation * Math.PI) / 180;
  return { cos: Math.cos(angle), sin: Math.sin(angle), across: 1 / t.tileWidth, up: 1 / t.tileHeight };
}

/** Which way the picture runs on the side the surface looks to: along +axis or -axis of the body. */
const facing = <S>(o: Arithmetic<S>, n: Triple<S>): Triple<S> => [o.sign(n[0]), o.sub(o.num(0), o.sign(n[1])), o.sign(n[2])];

/** The three sides a point of the surface sees. `point` and `normal` (any length) are in the coordinates of the body. */
export function boxSides<S>(o: Arithmetic<S>, point: Triple<S>, normal: Triple<S>, t: Tiling<S>): Triple<BoxSide<S>> {
  const size = normal.map((n, i) => o.mul(o.abs(n), o.num(BOX_RANK[i]!)));
  const largest = o.max(size[0]!, o.max(size[1]!, size[2]!));
  const raw = size.map((s) => o.max(o.sub(o.div(s, largest), o.num(1 - BOX_BLEND)), o.num(0)));
  const sum = o.add(raw[0]!, o.add(raw[1]!, raw[2]!));
  const way = facing(o, normal);
  // Across and up of the picture before it is turned.
  const flat: Triple<readonly [S, S]> = [[o.mul(way[0], point[1]), point[2]], [o.mul(way[1], point[0]), point[2]], [o.mul(way[2], point[0]), point[1]]];
  const side = (i: 0 | 1 | 2): BoxSide<S> => {
    const [a, b] = flat[i];
    return { weight: o.div(raw[i]!, sum), u: o.mul(o.add(o.mul(t.cos, a), o.mul(t.sin, b)), t.across), v: o.mul(o.sub(o.mul(t.cos, b), o.mul(t.sin, a)), t.up) };
  };
  return [side(0), side(1), side(2)];
}

/**
 * How a height rises along the axes of the body, from how it rises across and up the picture (per tile) on each side. The part along the normal of the surface
 * is still in it.
 */
export function boxSlope<S>(o: Arithmetic<S>, slopes: Triple<readonly [S, S]>, sides: Triple<BoxSide<S>>, normal: Triple<S>, t: Tiling<S>): Triple<S> {
  const way = facing(o, normal);
  const along = (i: 0 | 1 | 2): readonly [S, S] => {
    const across = o.mul(slopes[i][0], t.across), up = o.mul(slopes[i][1], t.up), w = sides[i].weight;
    return [o.mul(w, o.mul(way[i], o.sub(o.mul(t.cos, across), o.mul(t.sin, up)))), o.mul(w, o.add(o.mul(t.sin, across), o.mul(t.cos, up)))];
  };
  const [x, y, z] = [along(0), along(1), along(2)];
  return [o.add(y[0], z[0]), o.add(x[0], z[1]), o.add(x[1], y[1])];
}

/** One tile of a picture on a body, as a frame in the plane the picture is laid on from there. All of it in the coordinates of the body, in mm. */
export interface SurfaceTile {
  /** The side of the box: the axis it looks along, and whether it looks to its plus (1) or minus (-1) end. */
  axis: "x" | "y" | "z";
  side: 1 | -1;
  /** The lower left corner of the tile the point lies in, on the plane through the point. */
  origin: Triple<number>;
  /** Unit vectors along the lower and the left edge of the picture, turned with it, and out of the body. */
  across: Triple<number>;
  up: Triple<number>;
  normal: Triple<number>;
  /** Lengths of the two edges. */
  width: number;
  height: number;
}

/** The tile that shows at a point of the surface: of the side that has the largest share there. `normal` has any length. */
export function tileAt(t: { tileWidth: number; tileHeight: number; rotation: number }, point: Triple<number>, normal: Triple<number>): SurfaceTile {
  const tiling = tilingOf(t), sides = boxSides(NUMBERS, point, normal, tiling);
  const at = [0, 1, 2].reduce((best, i) => (sides[i]!.weight > sides[best]!.weight ? i : best)) as 0 | 1 | 2;
  const way = facing(NUMBERS, normal)[at], side = normal[at] < 0 ? -1 : 1;
  // Across and up before the turn, as in boxSides.
  const a: Triple<number> = at === 0 ? [0, way, 0] : [way, 0, 0], b: Triple<number> = at === 2 ? [0, 1, 0] : [0, 0, 1];
  const { cos, sin } = tiling;
  const along = (s: number, v: number): Triple<number> => [a[0] * s + b[0] * v, a[1] * s + b[1] * v, a[2] * s + b[2] * v];
  const across = along(cos, sin), up = along(-sin, cos);
  const { u, v } = sides[at], du = (u - Math.floor(u)) * t.tileWidth, dv = (v - Math.floor(v)) * t.tileHeight;
  const origin: Triple<number> = [point[0] - across[0] * du - up[0] * dv, point[1] - across[1] * du - up[1] * dv, point[2] - across[2] * du - up[2] * dv];
  const out: [number, number, number] = [0, 0, 0];
  out[at] = side;
  return { axis: (["x", "y", "z"] as const)[at], side, origin, across, up, normal: out, width: t.tileWidth, height: t.tileHeight };
}

export const NUMBERS: Arithmetic<number> = {
  num: (v) => v,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => a / b,
  max: Math.max,
  abs: Math.abs,
  sign: Math.sign,
};
