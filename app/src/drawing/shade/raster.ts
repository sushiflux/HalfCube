// The filling of a view: for every point of a picture which face lies in front and how bright it is. It gives points alone and knows nothing of lines.
//
// The same request gives the same bytes on every computer: only plus, minus, times, divide and square roots in 64 bits. Corners are put on a grid of 1/256 point,
// where what tells the two sides of an edge apart is a whole number and exact. A point on an edge that two triangles share belongs to exactly one of them
// (the upper and the left edges of a triangle are its own), so there are neither holes nor points filled twice.
import type { ShadeBody, ShadePicture, ShadeRequest } from "../types.ts";
import { SHADE_LIMITS } from "./limits.ts";

export class ShadeRefused extends Error {
  readonly reason: "tooMany" | "tooLong" | "failed";

  constructor(reason: ShadeRefused["reason"], message: string) {
    super(message);
    this.name = "ShadeRefused";
    this.reason = reason;
  }
}

export interface RasterLimits {
  readonly side: number;
  readonly view: number;
  readonly triangles: number;
  readonly work: number;
}

/** Parts of a point. */
const SUB = 256;
/** Corners further out than this, in parts of a point, are not drawn: beyond it the numbers of an edge are no longer exact. */
const FARTHEST = 2 ** 24;
/** Two faces nearer to each other than this, in mm of the model, lie at the same depth. */
const SAME_DEPTH = 1e-3;

/** From the upper left front, in the coordinates of the model. */
const LIGHT_LENGTH = Math.sqrt(0.25 * 0.25 + 0.55 * 0.55 + 0.8 * 0.8);
const LIGHT_X = -0.25 / LIGHT_LENGTH, LIGHT_Y = -0.55 / LIGHT_LENGTH, LIGHT_Z = 0.8 / LIGHT_LENGTH;
/** The colour is mixed with this much white, so that black lines stay easy to read. */
const WHITE_PART = 0.42;
/** The brightness of a face the light does not reach, and what the light adds at most. */
const BASE_LIGHT = 0.67, OWN_LIGHT = 0.39;
/** No face is ever white: white is where nothing lies. */
const BRIGHTEST = 250;

/** Red, green and blue for 256 steps of light. */
function shadesOf(color: string): Uint8Array {
  const hex = /^#[0-9a-f]{6}$/i.test(color) ? color : "#b8bec6";
  const out = new Uint8Array(256 * 3);
  for (let c = 0; c < 3; c++) {
    const own = parseInt(hex.slice(1 + 2 * c, 3 + 2 * c), 16), pale = own + (255 - own) * WHITE_PART;
    for (let i = 0; i < 256; i++) out[i * 3 + c] = Math.min(BRIGHTEST, Math.floor(pale * (BASE_LIGHT + (OWN_LIGHT * i) / 255) + 0.5));
  }
  return out;
}

/** The step of light of a face that looks along (a, b, c), as the place in the table of shades. */
function stepOf(a: number, b: number, c: number): number {
  const light = (a * LIGHT_X + b * LIGHT_Y + c * LIGHT_Z) / Math.sqrt(a * a + b * b + c * c);
  return light > 0 ? Math.min(255, Math.floor(light * 255)) * 3 : 0;
}

/** The corners of a body in the picture: x and y in parts of a point (y downwards), the depth towards the eye, and the normals as they lie in the drawing. */
function corners({ mesh, place }: ShadeBody, request: ShadeRequest, sx: number, sy: number) {
  const { basis: { right, up, towards }, box } = request;
  const { positions, normals, origin } = mesh;
  const count = Math.floor(positions.length / 3);
  const x = new Float64Array(count), y = new Float64Array(count), z = new Float64Array(count), n = new Float64Array(count * 3);
  const q = place?.turn ?? { x: 0, y: 0, z: 0, w: 1 }, move = place?.move ?? { x: 0, y: 0, z: 0 };
  const xx = 1 - 2 * (q.y * q.y + q.z * q.z), xy = 2 * (q.x * q.y - q.w * q.z), xz = 2 * (q.x * q.z + q.w * q.y);
  const yx = 2 * (q.x * q.y + q.w * q.z), yy = 1 - 2 * (q.x * q.x + q.z * q.z), yz = 2 * (q.y * q.z - q.w * q.x);
  const zx = 2 * (q.x * q.z - q.w * q.y), zy = 2 * (q.y * q.z + q.w * q.x), zz = 1 - 2 * (q.x * q.x + q.y * q.y);
  for (let i = 0; i < count; i++) {
    const px = positions[3 * i]! + origin.x, py = positions[3 * i + 1]! + origin.y, pz = positions[3 * i + 2]! + origin.z;
    const mx = xx * px + xy * py + xz * pz + move.x, my = yx * px + yy * py + yz * pz + move.y, mz = zx * px + zy * py + zz * pz + move.z;
    const u = Math.round((mx * right.x + my * right.y + mz * right.z - box.minU) * sx);
    const v = Math.round((box.maxV - (mx * up.x + my * up.y + mz * up.z)) * sy);
    const w = mx * towards.x + my * towards.y + mz * towards.z;
    const there = Math.abs(u) <= FARTHEST && Math.abs(v) <= FARTHEST && Number.isFinite(w);
    x[i] = there ? u : NaN;
    y[i] = there ? v : NaN;
    z[i] = w;
    const a = normals[3 * i]!, b = normals[3 * i + 1]!, c = normals[3 * i + 2]!;
    n[3 * i] = xx * a + xy * b + xz * c;
    n[3 * i + 1] = yx * a + yy * b + yz * c;
    n[3 * i + 2] = zx * a + zy * b + zz * c;
  }
  return { x, y, z, n };
}

/** `skipped`: triangles with a corner that is no place, which are left out. */
export function shadePicture(request: ShadeRequest, limits: RasterLimits = SHADE_LIMITS): ShadePicture & { readonly skipped: number } {
  const { columns, rows, box, bodies } = request;
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1) throw new ShadeRefused("failed", "The picture has no size.");
  if (columns > limits.side || rows > limits.side || columns * rows > limits.view) throw new ShadeRefused("tooMany", "The picture has too many points.");
  // Parts of a point per mm of the model.
  const sx = (columns * SUB) / (box.maxU - box.minU), sy = (rows * SUB) / (box.maxV - box.minV);
  if (!(sx > 0 && sy > 0 && Number.isFinite(sx) && Number.isFinite(sy))) throw new ShadeRefused("failed", "The outline of the view has no size.");
  let triangles = 0;
  for (const { mesh } of bodies) triangles += Math.floor(mesh.indices.length / 3);
  if (triangles > limits.triangles) throw new ShadeRefused("tooMany", "The view has too many triangles.");

  const rgb = new Uint8Array(columns * rows * 3).fill(255);
  const depth = new Float64Array(columns * rows).fill(-Infinity);
  // Rounding the corners moves a sloping face in depth, the more the coarser the points are: four parts of a point, in mm.
  const near = Math.max(SAME_DEPTH, 4 / Math.max(sx, sy));
  const known = new Map<string, Uint8Array>();
  const shades = (color: string): Uint8Array => known.get(color) ?? known.set(color, shadesOf(color)).get(color)!;
  let work = 0, skipped = 0;

  for (const body of bodies) {
    const { indices, triangleFace } = body.mesh;
    const { x, y, z, n } = corners(body, request, sx, sy);
    const own = shades(body.color);
    const faces = new Map<number, Uint8Array>();
    for (const [face, color] of body.faceColors ?? []) faces.set(face, shades(color));

    for (let t = 0; t + 2 < indices.length; t += 3) {
      const i = indices[t]!;
      let j = indices[t + 1]!, k = indices[t + 2]!;
      const x0 = x[i]!, y0 = y[i]!;
      let x1 = x[j]!, y1 = y[j]!, x2 = x[k]!, y2 = y[k]!;
      // y points down: what faces the eye has a negative area. The two last corners change places, so that inside is above zero for all three edges.
      let area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (!(area < 0)) {
        if (Number.isNaN(area)) skipped++;
        continue;
      }
      [j, k, x1, y1, x2, y2, area] = [k, j, x2, y2, x1, y1, -area];
      const lowX = Math.max(0, Math.ceil((Math.min(x0, x1, x2) - SUB / 2) / SUB)), highX = Math.min(columns - 1, Math.floor((Math.max(x0, x1, x2) - SUB / 2) / SUB));
      const lowY = Math.max(0, Math.ceil((Math.min(y0, y1, y2) - SUB / 2) / SUB)), highY = Math.min(rows - 1, Math.floor((Math.max(y0, y1, y2) - SUB / 2) / SUB));
      if (lowX > highX || lowY > highY) continue;

      // The three edges, each opposite its corner: how far inside the first point of the box lies, how much that changes from point to point and row to row, and
      // from where on a point counts. A point that lies on an edge counts for the upper and the left edges only.
      const fx = lowX * SUB + SUB / 2, fy = lowY * SUB + SUB / 2;
      const ax = x2 - x1, ay = y2 - y1, bx = x0 - x2, by = y0 - y2, cx = x1 - x0, cy = y1 - y0;
      let ea = ax * (fy - y1) - ay * (fx - x1), eb = bx * (fy - y2) - by * (fx - x2), ec = cx * (fy - y0) - cy * (fx - x0);
      const sa = -ay * SUB, sb = -by * SUB, sc = -cy * SUB;
      const la = ay < 0 || (ay === 0 && ax > 0) ? 0 : 1, lb = by < 0 || (by === 0 && bx > 0) ? 0 : 1, lc = cy < 0 || (cy === 0 && cx > 0) ? 0 : 1;

      const z0 = z[i]!, z1 = z[j]!, z2 = z[k]!;
      const n0 = n[3 * i]!, n1 = n[3 * i + 1]!, n2 = n[3 * i + 2]!, m0 = n[3 * j]!, m1 = n[3 * j + 1]!, m2 = n[3 * j + 2]!, o0 = n[3 * k]!, o1 = n[3 * k + 1]!, o2 = n[3 * k + 2]!;
      const flat = n0 === m0 && n1 === m1 && n2 === m2 && n0 === o0 && n1 === o1 && n2 === o2 ? stepOf(n0, n1, n2) : -1;
      const colors = faces.size ? (faces.get(triangleFace[t / 3]!) ?? own) : own;
      const width = highX - lowX;

      work += highY - lowY + 1;
      for (let row = lowY; row <= highY; row++, ea += ax * SUB, eb += bx * SUB, ec += cx * SUB) {
        // The stretch of the row that lies inside all three edges.
        let from = 0, to = width;
        if (sa > 0) from = Math.max(from, Math.ceil((la - ea) / sa));
        else if (sa < 0) to = Math.min(to, Math.floor((ea - la) / -sa));
        else if (ea < la) continue;
        if (sb > 0) from = Math.max(from, Math.ceil((lb - eb) / sb));
        else if (sb < 0) to = Math.min(to, Math.floor((eb - lb) / -sb));
        else if (eb < lb) continue;
        if (sc > 0) from = Math.max(from, Math.ceil((lc - ec) / sc));
        else if (sc < 0) to = Math.min(to, Math.floor((ec - lc) / -sc));
        else if (ec < lc) continue;
        if (from > to) continue;
        work += to - from + 1;
        if (work > limits.work) throw new ShadeRefused("tooLong", "The view takes too much work.");
        for (let step = from, at = row * columns + lowX + from; step <= to; step++, at++) {
          const wa = (ea + step * sa) / area, wb = (eb + step * sb) / area;
          const deep = z2 + wa * (z0 - z2) + wb * (z1 - z2);
          if (!(deep > depth[at]! + near)) continue;
          depth[at] = deep;
          let shade = flat;
          if (shade < 0) {
            const wc = 1 - wa - wb;
            shade = stepOf(wa * n0 + wb * m0 + wc * o0, wa * n1 + wb * m1 + wc * o1, wa * n2 + wb * m2 + wc * o2);
          }
          rgb[3 * at] = colors[shade]!;
          rgb[3 * at + 1] = colors[shade + 1]!;
          rgb[3 * at + 2] = colors[shade + 2]!;
        }
      }
    }
  }
  return { key: request.key, columns, rows, rgb, skipped };
}
