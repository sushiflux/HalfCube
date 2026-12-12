// The triangles of a large mesh in a tree of boxes, so that a ray looks at a few hundred of them instead of at all. Plain arithmetic, tested in Node.
//
// The triangles are sorted along a curve that fills the box of the mesh (neighbours on the curve are neighbours in space), cut into leaves of a few triangles each,
// and the boxes are joined two by two from the leaves to the root. The tree holds numbers only: the place of a node gives its children and its parent.
//
// The answers are exactly the ones of a search through all triangles (rayMesh, rayMeshAll in picking.ts): the same test decides about a triangle, and among
// triangles that are met at the same distance the one with the lowest number wins. The boxes only rule out what cannot be met.
//
// Building takes longer than a frame for a large mesh, so it is a generator that can be left after every few thousand triangles (buildMeshTree), and TreeKeeper
// runs it in small pieces between the frames.
import type { Ray } from "./camera.ts";
import { rayTriangle, WHOLE_RAY, type MeshHit, type RayRange } from "./picking.ts";
import { xyzLike, type XyzArray } from "./render-origin.ts";

/** Meshes with fewer triangles than this are searched from end to end: that takes well under a millisecond. */
export const TREE_FROM_TRIANGLES = 20_000;

/** The triangles of a leaf. */
const LEAF = 8;
/** After this many triangles (or boxes) of one step the builder offers to pause. */
const PAUSE_EVERY = 8192;
/** The bits of each coordinate on the curve. */
const CURVE_BITS = 10;

export interface MeshTree {
  readonly positions: XyzArray;
  readonly indices: Uint32Array;
  /** The triangles in the order of the curve; leaf k has the LEAF ones from k * LEAF on. */
  readonly order: Uint32Array;
  /**
   * min x y z, max x y z per node; the root is node 1, the children of n are 2n and 2n + 1, the leaves begin at `leaves`. A node without triangles is empty (min > max).
   * Of the kind of `positions` (render-origin.ts xyzLike): a float32 box around float64 corners far from the origin could round past them.
   */
  readonly boxes: XyzArray;
  readonly leaves: number;
}

/** Spreads the lowest ten bits of a number so that two free bits follow each. */
function spread(v: number): number {
  let x = v & 0x3ff;
  x = (x | (x << 16)) & 0x030000ff;
  x = (x | (x << 8)) & 0x0300f00f;
  x = (x | (x << 4)) & 0x030c30c3;
  return (x | (x << 2)) & 0x09249249;
}

/** Builds the tree of a mesh; it yields whenever some thousand triangles are done, so the caller decides how long it runs at a time. */
export function* buildMeshTree(positions: XyzArray, indices: Uint32Array): Generator<void, MeshTree> {
  const count = Math.floor(indices.length / 3);
  // The box of the mesh, over the corners that are used.
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count * 3; i++) {
    const p = indices[i]! * 3;
    for (let k = 0; k < 3; k++) {
      const v = positions[p + k]!;
      if (v < min[k]!) min[k] = v;
      if (v > max[k]!) max[k] = v;
    }
    if (i % (PAUSE_EVERY * 4) === 0) yield;
  }
  const cells = 2 ** CURVE_BITS - 1;
  const sx = cells / Math.max(max[0]! - min[0]!, 1e-30), sy = cells / Math.max(max[1]! - min[1]!, 1e-30), sz = cells / Math.max(max[2]! - min[2]!, 1e-30);
  const [mx, my, mz] = min as [number, number, number];
  let codes = new Uint32Array(count), order = new Uint32Array(count);
  for (let t = 0; t < count; t++) {
    const a = indices[t * 3]! * 3, b = indices[t * 3 + 1]! * 3, c = indices[t * 3 + 2]! * 3;
    const x = ((positions[a]! + positions[b]! + positions[c]!) / 3 - mx) * sx;
    const y = ((positions[a + 1]! + positions[b + 1]! + positions[c + 1]!) / 3 - my) * sy;
    const z = ((positions[a + 2]! + positions[b + 2]! + positions[c + 2]!) / 3 - mz) * sz;
    codes[t] = spread(x) | (spread(y) << 1) | (spread(z) << 2);
    order[t] = t;
    if (t % PAUSE_EVERY === 0) yield;
  }
  // Sorted by the code, ten bits at a time. Each round keeps the order of equal ones.
  let codes2 = new Uint32Array(count), order2 = new Uint32Array(count);
  for (let shift = 0; shift < 3 * CURVE_BITS; shift += 10) {
    const starts = new Uint32Array(1025);
    for (let i = 0; i < count; i++) {
      starts[((codes[i]! >>> shift) & 1023) + 1]!++;
      if (i % (PAUSE_EVERY * 8) === 0) yield;
    }
    for (let i = 0; i < 1024; i++) starts[i + 1]! += starts[i]!;
    for (let i = 0; i < count; i++) {
      const at = starts[(codes[i]! >>> shift) & 1023]!++;
      codes2[at] = codes[i]!;
      order2[at] = order[i]!;
      if (i % PAUSE_EVERY === 0) yield;
    }
    [codes, codes2] = [codes2, codes];
    [order, order2] = [order2, order];
  }
  // The boxes: the leaves from their triangles, every other node from its two children.
  let leaves = 1;
  while (leaves * LEAF < count) leaves *= 2;
  const boxes = xyzLike(positions, leaves * 2 * 6);
  for (let n = 0; n < leaves * 2; n++) {
    boxes.fill(Infinity, n * 6, n * 6 + 3);
    boxes.fill(-Infinity, n * 6 + 3, n * 6 + 6);
    if (n % PAUSE_EVERY === 0) yield;
  }
  for (let i = 0; i < count; i++) {
    const t = order[i]!;
    const at = (leaves + Math.floor(i / LEAF)) * 6;
    for (let c = 0; c < 3; c++) {
      const p = indices[t * 3 + c]! * 3;
      for (let k = 0; k < 3; k++) {
        const v = positions[p + k]!;
        if (v < boxes[at + k]!) boxes[at + k] = v;
        if (v > boxes[at + 3 + k]!) boxes[at + 3 + k] = v;
      }
    }
    if (i % PAUSE_EVERY === 0) yield;
  }
  for (let n = leaves - 1; n >= 1; n--) {
    const at = n * 6, a = at * 2, b = a + 6;
    for (let k = 0; k < 3; k++) {
      boxes[at + k] = Math.min(boxes[a + k]!, boxes[b + k]!);
      boxes[at + 3 + k] = Math.max(boxes[a + 3 + k]!, boxes[b + 3 + k]!);
    }
    if (n % PAUSE_EVERY === 0) yield;
  }
  return { positions, indices, order, boxes, leaves };
}

// The nodes still to be looked at and where the ray enters them. The search never calls itself, so one list is enough.
const stackNode = new Int32Array(128);
const stackEnter = new Float64Array(128);

/** Where the ray enters the box of a node, or Infinity when it misses it. Rounding must never rule out a box that is touched, so the box counts as a trace larger. */
function enter(boxes: XyzArray, node: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, margin: number): number {
  const at = node * 6;
  if (boxes[at]! > boxes[at + 3]!) return Infinity;
  let near = 0, far = Infinity;
  if (dx !== 0) {
    const a = (boxes[at]! - margin - ox) / dx, b = (boxes[at + 3]! + margin - ox) / dx;
    if (a < b) {
      if (a > near) near = a;
      if (b < far) far = b;
    } else {
      if (b > near) near = b;
      if (a < far) far = a;
    }
  } else if (ox < boxes[at]! - margin || ox > boxes[at + 3]! + margin) return Infinity;
  if (dy !== 0) {
    const a = (boxes[at + 1]! - margin - oy) / dy, b = (boxes[at + 4]! + margin - oy) / dy;
    if (a < b) {
      if (a > near) near = a;
      if (b < far) far = b;
    } else {
      if (b > near) near = b;
      if (a < far) far = a;
    }
  } else if (oy < boxes[at + 1]! - margin || oy > boxes[at + 4]! + margin) return Infinity;
  if (dz !== 0) {
    const a = (boxes[at + 2]! - margin - oz) / dz, b = (boxes[at + 5]! + margin - oz) / dz;
    if (a < b) {
      if (a > near) near = a;
      if (b < far) far = b;
    } else {
      if (b > near) near = b;
      if (a < far) far = a;
    }
  } else if (oz < boxes[at + 2]! - margin || oz > boxes[at + 5]! + margin) return Infinity;
  return near <= far ? near : Infinity;
}

/** How much larger the boxes count: a millionth of the largest number in the arithmetic. */
function marginOf(tree: MeshTree, ray: Ray): number {
  let largest = 1e-3;
  for (let k = 0; k < 3; k++) largest = Math.max(largest, Math.abs(tree.boxes[6 + k]!), Math.abs(tree.boxes[9 + k]!), Math.abs(ray.origin[k]!));
  return Number.isFinite(largest) ? largest * 1e-6 : 0;
}

function testTriangle(tree: MeshTree, t: number, ray: Ray): number | null {
  const { positions: p, indices } = tree;
  const a = indices[t * 3]! * 3, b = indices[t * 3 + 1]! * 3, c = indices[t * 3 + 2]! * 3;
  return rayTriangle(ray, p[a]!, p[a + 1]!, p[a + 2]!, p[b]!, p[b + 1]!, p[b + 2]!, p[c]!, p[c + 1]!, p[c + 2]!);
}

/** The nearest triangle the ray meets within the range. */
export function rayTree(tree: MeshTree, ray: Ray, range: RayRange = WHOLE_RAY): MeshHit | null {
  const { boxes, leaves, order } = tree;
  const [ox, oy, oz] = ray.origin, [dx, dy, dz] = ray.dir;
  const margin = marginOf(tree, ray);
  let bestT = Infinity, bestTriangle = -1;
  let top = 0;
  const root = enter(boxes, 1, ox, oy, oz, dx, dy, dz, margin);
  if (root === Infinity) return null;
  stackNode[top] = 1;
  stackEnter[top++] = root;
  while (top > 0) {
    let node = stackNode[--top]!;
    // A box the ray enters at the distance of the best hit can still hold a triangle at that very distance with a lower number.
    if (stackEnter[top]! > bestT + margin || stackEnter[top]! > range.to) continue;
    if (node < leaves) {
      node *= 2;
      const a = enter(boxes, node, ox, oy, oz, dx, dy, dz, margin), b = enter(boxes, node + 1, ox, oy, oz, dx, dy, dz, margin);
      // The nearer one is looked at first.
      const aFirst = a <= b;
      const far = aFirst ? b : a, near = aFirst ? a : b;
      if (far !== Infinity) {
        stackNode[top] = aFirst ? node + 1 : node;
        stackEnter[top++] = far;
      }
      if (near !== Infinity) {
        stackNode[top] = aFirst ? node : node + 1;
        stackEnter[top++] = near;
      }
      continue;
    }
    const first = (node - leaves) * LEAF;
    for (let i = first; i < Math.min(first + LEAF, order.length); i++) {
      const triangle = order[i]!;
      const t = testTriangle(tree, triangle, ray);
      if (t === null || t < range.from || t >= range.to) continue;
      if (t < bestT || (t === bestT && triangle < bestTriangle)) {
        bestT = t;
        bestTriangle = triangle;
      }
    }
  }
  return bestTriangle < 0 ? null : { triangle: bestTriangle, t: bestT };
}

/** Every triangle the ray meets within the range, nearest first; the ones at the same distance in the order of their numbers. */
export function rayTreeAll(tree: MeshTree, ray: Ray, range: RayRange = WHOLE_RAY): MeshHit[] {
  const { boxes, leaves, order } = tree;
  const [ox, oy, oz] = ray.origin, [dx, dy, dz] = ray.dir;
  const margin = marginOf(tree, ray);
  const hits: MeshHit[] = [];
  let top = 0;
  stackNode[top++] = 1;
  while (top > 0) {
    const node = stackNode[--top]!;
    if (enter(boxes, node, ox, oy, oz, dx, dy, dz, margin) === Infinity) continue;
    if (node < leaves) {
      stackNode[top++] = node * 2;
      stackNode[top++] = node * 2 + 1;
      continue;
    }
    const first = (node - leaves) * LEAF;
    for (let i = first; i < Math.min(first + LEAF, order.length); i++) {
      const t = testTriangle(tree, order[i]!, ray);
      if (t !== null && t >= range.from && t < range.to) hits.push({ triangle: order[i]!, t });
    }
  }
  return hits.sort((a, b) => a.t - b.t || a.triangle - b.triangle);
}

/** Runs what it is given a little later, after the window had time for its frames. */
export type Scheduler = (run: () => void) => void;

/** A piece of building takes about this long, and the window has this long for itself before the next one (ms): a frame of a moving view still fits. */
const SLICE_MS = 4;
const PAUSE_MS = 8;

interface Asker {
  /** False as soon as the one who asked has no use for the tree any more (the body went). */
  readonly wanted: () => boolean;
  readonly ready: () => void;
}

interface Job {
  readonly positions: XyzArray;
  readonly indices: Uint32Array;
  readonly askers: Asker[];
  steps: Generator<void, MeshTree> | null;
}

/**
 * The trees of the large meshes. Each is built once, in small pieces between the frames, and belongs to the arrays of its mesh: several views of a body and
 * a body that comes back unchanged share it, and it goes when the arrays go.
 */
export class TreeKeeper {
  private readonly trees = new WeakMap<XyzArray, MeshTree>();
  private jobs: Job[] = [];
  private scheduled = false;
  private readonly schedule: Scheduler;
  private readonly now: () => number;

  constructor(schedule: Scheduler = (run) => setTimeout(run, PAUSE_MS), now: () => number = () => performance.now()) {
    this.schedule = schedule;
    this.now = now;
  }

  /** The tree of a mesh, or null while there is none (a small mesh never gets one). */
  find(positions: XyzArray, indices: Uint32Array): MeshTree | null {
    const tree = this.trees.get(positions);
    return tree?.indices === indices ? tree : null;
  }

  /** Has the tree of a large mesh built, unless it is there or being built; `ready` is called once when it is. */
  ask(positions: XyzArray, indices: Uint32Array, wanted: () => boolean, ready: () => void): void {
    if (indices.length / 3 < TREE_FROM_TRIANGLES || this.find(positions, indices)) return;
    let job = this.jobs.find((j) => j.positions === positions && j.indices === indices);
    if (!job) this.jobs.push((job = { positions, indices, askers: [], steps: null }));
    job.askers.push({ wanted, ready });
    this.next();
  }

  private next(): void {
    if (this.scheduled || this.jobs.length === 0) return;
    this.scheduled = true;
    this.schedule(() => {
      this.scheduled = false;
      this.work();
      this.next();
    });
  }

  private work(): void {
    const until = this.now() + SLICE_MS;
    this.jobs = this.jobs.filter((j) => j.askers.some((a) => a.wanted()));
    const job = this.jobs[0];
    if (!job) return;
    job.steps ??= buildMeshTree(job.positions, job.indices);
    do {
      const step = job.steps.next();
      if (!step.done) continue;
      this.trees.set(job.positions, step.value);
      this.jobs.shift();
      for (const a of job.askers) if (a.wanted()) a.ready();
      return;
    } while (this.now() < until);
  }
}

/** The trees of this window. */
export const meshTrees = new TreeKeeper();
