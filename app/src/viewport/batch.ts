// Drawing many bodies in few draw calls. Every draw call costs the processor time of its own, however small the body is: a thousand small bodies take longer than
// one body with all their triangles. So the bodies of a large model are merged into chunks, and every chunk is one draw call. What differs between the bodies (colour,
// roughness, depth slot) is read from a table by a number every vertex carries (three-batch.ts), so a chunk shows what its bodies would show one by one.
//
// Only drawing knows the chunks. Picking, marks, the section and everything else work on the bodies.
//
// This file holds the pure part, tested in Node: which bodies go into one chunk, and the merged buffers.
import { boundsCenter, isEmptyBounds, type Bounds, type Vec3 } from "./math.ts";
import { anchorOf, REBASE_LIMIT_MM, type XyzArray } from "./render-origin.ts";

/** A model with fewer bodies is drawn body by body: it has no need of chunks. */
export const BATCH_FROM_BODIES = 64;
/** A chunk holds bodies from one cell of this size, so its vertices are as near to its anchor as those of a body alone (render-origin.ts) and chunks outside the picture are left out. */
export const BATCH_CELL_MM = 2 * REBASE_LIMIT_MM;
/** A chunk takes no further body beyond this many triangles (or line segments): it is made again when one of its bodies changes. */
export const BATCH_LIMIT = 100_000;

/** The cell a body belongs to. */
export function cellOf(bounds: Bounds): string {
  if (isEmptyBounds(bounds)) return "0,0,0";
  return boundsCenter(bounds).map((v) => Math.round(v / BATCH_CELL_MM)).join(",");
}

/** One thing to put into a chunk: what it must have in common with the others, and how large it is. */
export interface BatchItem<T> {
  item: T;
  /** Only items with the same key share a chunk. */
  key: string;
  size: number;
}

/** A chunk that exists, as the plan sees it. */
export interface BatchRoom<C> {
  chunk: C | null;
  key: string;
  size: number;
}

/**
 * Where new items go: into a chunk with the same key that has room, else into new ones. An item that would be alone in a new chunk is left out: it gains nothing.
 * `limit`: the size from which a chunk takes nothing more.
 */
export function planChunks<T, C>(items: readonly BatchItem<T>[], chunks: readonly BatchRoom<C>[], limit = BATCH_LIMIT): { chunk: C | null; key: string; items: T[] }[] {
  const open = new Map<string, BatchRoom<C> & { items: T[] }>();
  for (const c of chunks) if (c.size < limit && !open.has(c.key)) open.set(c.key, { ...c, items: [] });
  const plans: (BatchRoom<C> & { items: T[] })[] = [...open.values()];
  for (const { item, key, size } of items) {
    let room = open.get(key);
    if (!room || (room.size > 0 && room.size + size > limit)) {
      room = { chunk: null, key, size: 0, items: [] };
      open.set(key, room);
      plans.push(room);
    }
    room.items.push(item);
    room.size += size;
  }
  return plans.filter((p) => p.items.length > (p.chunk === null ? 1 : 0)).map(({ chunk, key, items: taken }) => ({ chunk, key, items: taken }));
}

/** A body's mesh as it goes into a chunk. */
export interface MeshPart {
  positions: XyzArray;
  normals: Float32Array;
  indices: Uint32Array;
  bounds: Bounds;
  /** The table row of the body, or of every triangle where faces have rows of their own. */
  rows: number | ((triangle: number) => number);
}

export interface MergedMesh {
  anchor: Vec3;
  /** Relative to the anchor. */
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** The table row of every vertex. */
  rows: Float32Array;
  bounds: Bounds;
}

export const unionOf = (list: readonly Bounds[]): Bounds => ({
  min: [0, 1, 2].map((k) => Math.min(...list.map((b) => b.min[k]!))) as unknown as Vec3,
  max: [0, 1, 2].map((k) => Math.max(...list.map((b) => b.max[k]!))) as unknown as Vec3,
});

/** The meshes as one, in their order. */
export function mergeMeshes(parts: readonly MeshPart[]): MergedMesh {
  const values = parts.reduce((n, p) => n + p.positions.length, 0);
  const bounds = unionOf(parts.map((p) => p.bounds));
  const anchor = anchorOf(bounds);
  const out: MergedMesh = { anchor, positions: new Float32Array(values), normals: new Float32Array(values), indices: new Uint32Array(parts.reduce((n, p) => n + p.indices.length, 0)), rows: new Float32Array(values / 3), bounds };
  let at = 0, index = 0;
  for (const p of parts) {
    const first = at / 3;
    for (let i = 0; i < p.positions.length; i += 3) {
      out.positions[at + i] = p.positions[i]! - anchor[0];
      out.positions[at + i + 1] = p.positions[i + 1]! - anchor[1];
      out.positions[at + i + 2] = p.positions[i + 2]! - anchor[2];
    }
    out.normals.set(p.normals, at);
    for (let i = 0; i < p.indices.length; i++) out.indices[index + i] = p.indices[i]! + first;
    if (typeof p.rows === "number") out.rows.fill(p.rows, first, first + p.positions.length / 3);
    else for (let t = 0; t * 3 < p.indices.length; t++) for (let c = 0; c < 3; c++) out.rows[first + p.indices[t * 3 + c]!] = p.rows(t);
    at += p.positions.length;
    index += p.indices.length;
  }
  return out;
}

/** Arrays of one kind behind each other; 64-bit as soon as one of them is. */
export function joined(list: readonly XyzArray[]): XyzArray {
  const n = list.reduce((sum, a) => sum + a.length, 0);
  const out = list.some((a) => a instanceof Float64Array) ? new Float64Array(n) : new Float32Array(n);
  let at = 0;
  for (const a of list) {
    out.set(a, at);
    at += a.length;
  }
  return out;
}

/** Arrays of 32-bit numbers behind each other. */
export const joined32 = (list: readonly Float32Array[]): Float32Array => joined(list) as Float32Array;
