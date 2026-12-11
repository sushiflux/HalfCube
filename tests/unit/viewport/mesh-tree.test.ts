// The tree of a large mesh (viewport/mesh-tree.ts): it gives exactly the answers of a search through all triangles, whole and within a part of the ray, it looks
// at a small part of the mesh only, and it is built in pieces that leave the window its frames, once for everybody, and not at all for a body that went.
import { describe, expect, it } from "vitest";
import type { Ray } from "../../../app/src/viewport/camera.ts";
import { normalize, type Vec3 } from "../../../app/src/viewport/math.ts";
import { buildMeshTree, rayTree, rayTreeAll, TREE_FROM_TRIANGLES, TreeKeeper, type MeshTree } from "../../../app/src/viewport/mesh-tree.ts";
import { rayMesh, rayMeshAll } from "../../../app/src/viewport/picking.ts";

interface Mesh {
  positions: Float32Array;
  indices: Uint32Array;
}

const treeOf = ({ positions, indices }: Mesh): MeshTree => {
  const steps = buildMeshTree(positions, indices);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};

/** Numbers that are the same in every run. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

/** A bumpy ball of 2 * n * n triangles round a place. */
function ball(n: number, middle: Vec3 = [0, 0, 0]): Mesh {
  const positions = new Float32Array((n + 1) * (n + 1) * 3);
  for (let j = 0, at = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI, b = (j / n - 0.5) * Math.PI;
    const r = 50 + 2 * Math.sin(9 * a) * Math.cos(7 * b);
    positions[at++] = middle[0] + r * Math.cos(b) * Math.cos(a);
    positions[at++] = middle[1] + r * Math.cos(b) * Math.sin(a);
    positions[at++] = middle[2] + r * Math.sin(b);
  }
  const indices: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const p = j * (n + 1) + i;
    indices.push(p, p + 1, p + n + 2, p, p + n + 2, p + n + 1);
  }
  return { positions, indices: Uint32Array.from(indices) };
}

/** A plate of squares at whole numbers: rays through its corners and along its sides meet several triangles at one distance. */
function plates(): Mesh {
  const positions: number[] = [];
  for (const z of [0, 3, 3, 8]) for (let x = 0; x < 12; x++) for (let y = 0; y < 12; y++) positions.push(x, y, z, x + 1, y, z, x + 1, y + 1, z, x, y, z, x + 1, y + 1, z, x, y + 1, z);
  return { positions: Float32Array.from(positions), indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i) };
}

function raysAt(middle: Vec3, count: number): Ray[] {
  const next = random(7);
  const part = () => next() * 2 - 1;
  return Array.from({ length: count }, () => {
    const origin: Vec3 = [middle[0] + part() * 200, middle[1] + part() * 200, middle[2] + part() * 200];
    const aim: Vec3 = [middle[0] + part() * 55, middle[1] + part() * 55, middle[2] + part() * 55];
    return { origin, dir: normalize([aim[0] - origin[0], aim[1] - origin[1], aim[2] - origin[2]]) };
  });
}

describe("a ray in the tree", () => {
  for (const middle of [[0, 0, 0], [4000, -2500, 900]] as const) {
    it(`meets what a search through all triangles finds, whole and within a part of the ray (mesh round ${middle.join(", ")})`, () => {
      const mesh = ball(60, middle);
      const tree = treeOf(mesh);
      let met = 0;
      for (const ray of raysAt(middle, 300)) {
        const all = rayMeshAll(ray, mesh.positions, mesh.indices);
        if (all.length > 0) met++;
        expect(rayTree(tree, ray)).toEqual(rayMesh(ray, mesh.positions, mesh.indices));
        expect(rayTreeAll(tree, ray).map((h) => h.t)).toEqual(all.map((h) => h.t));
        const range = { from: (all[0]?.t ?? 100) + 1e-6, to: (all.at(-1)?.t ?? 200) + 0.5 };
        expect(rayTree(tree, ray, range)).toEqual(rayMesh(ray, mesh.positions, mesh.indices, range));
        expect(rayTreeAll(tree, ray, range).map((h) => h.t)).toEqual(rayMeshAll(ray, mesh.positions, mesh.indices, range).map((h) => h.t));
      }
      expect(met).toBeGreaterThan(150);
    });
  }

  it("takes the same triangle as the search when several are met at one distance: through corners, along sides, on two plates in one place", () => {
    const mesh = plates();
    const tree = treeOf(mesh);
    for (let x = 0; x <= 12; x += 0.5) for (let y = 0; y <= 12; y += 0.5) for (const [z, dz] of [[20, -1], [5, -1], [-5, 1]] as const) {
      const ray: Ray = { origin: [x, y, z], dir: [0, 0, dz] };
      expect(rayTree(tree, ray)).toEqual(rayMesh(ray, mesh.positions, mesh.indices));
      const sorted = (hits: readonly { t: number; triangle: number }[]) => [...hits].sort((a, b) => a.t - b.t || a.triangle - b.triangle);
      expect(rayTreeAll(tree, ray)).toEqual(sorted(rayMeshAll(ray, mesh.positions, mesh.indices)));
    }
  });

  it("answers for a mesh with nothing in it, one triangle, and triangles without an area", () => {
    const down: Ray = { origin: [0.2, 0.2, 5], dir: [0, 0, -1] };
    expect(rayTree(treeOf({ positions: new Float32Array(0), indices: new Uint32Array(0) }), down)).toBeNull();
    expect(rayTreeAll(treeOf({ positions: new Float32Array(0), indices: new Uint32Array(0) }), down)).toEqual([]);
    const positions = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(rayTree(treeOf({ positions, indices: Uint32Array.from([0, 1, 2]) }), down)).toEqual({ triangle: 0, t: 5 });
    expect(rayTree(treeOf({ positions, indices: Uint32Array.from([0, 0, 0, 1, 1, 2, 0, 1, 2]) }), down)).toEqual({ triangle: 2, t: 5 });
  });

  it("looks at a small part of a large mesh: the boxes rule out the rest", () => {
    const mesh = ball(200);
    const tree = treeOf(mesh);
    // The numbers of the triangles the search reads are counted at the array it reads them from.
    let read = 0;
    const counted: MeshTree = { ...tree, indices: new Proxy(tree.indices, { get: (target, key) => (typeof key === "string" && /^\d+$/.test(key) ? (read++, target[Number(key)]) : Reflect.get(target, key)) }) };
    const rays = raysAt([0, 0, 0], 200);
    for (const ray of rays) expect(rayTree(counted, ray)).toEqual(rayTree(tree, ray));
    expect(read / 3 / rays.length).toBeLessThan(mesh.indices.length / 3 / 500);
  });
});

describe("the trees of the window", () => {
  const large = ball(Math.ceil(Math.sqrt(TREE_FROM_TRIANGLES / 2)) + 20);

  /** A keeper whose pieces run when the test says so, on a clock that moves a millisecond with every look at it. */
  function keeper() {
    const queue: (() => void)[] = [];
    let now = 0;
    const trees = new TreeKeeper((run) => queue.push(run), () => now++);
    const runAll = () => {
      let pieces = 0;
      while (queue.length > 0) {
        expect(queue).toHaveLength(1);
        queue.shift()!();
        pieces++;
      }
      return pieces;
    };
    return { trees, queue, runAll };
  }

  it("are built in many short pieces after the one who asks went on, and said to be ready once", () => {
    const { trees, runAll } = keeper();
    let ready = 0;
    trees.ask(large.positions, large.indices, () => true, () => ready++);
    expect(trees.find(large.positions, large.indices)).toBeNull();
    expect(runAll()).toBeGreaterThan(3);
    expect(ready).toBe(1);
    expect(trees.find(large.positions, large.indices)?.positions).toBe(large.positions);
    trees.ask(large.positions, large.indices, () => true, () => ready++);
    expect(runAll()).toBe(0);
    expect(ready).toBe(1);
  });

  it("are shared by everybody who asks for the same mesh, and never made for a small one", () => {
    const { trees, runAll } = keeper();
    const told: string[] = [];
    trees.ask(large.positions, large.indices, () => true, () => told.push("a"));
    trees.ask(large.positions, large.indices, () => true, () => told.push("b"));
    trees.ask(large.positions, large.indices, () => false, () => told.push("gone"));
    runAll();
    expect(told).toEqual(["a", "b"]);
    const small = ball(20);
    trees.ask(small.positions, small.indices, () => true, () => told.push("small"));
    expect(runAll()).toBe(0);
    expect(trees.find(small.positions, small.indices)).toBeNull();
  });

  it("are given up as soon as nobody needs them: the body went, the next one has its turn", () => {
    const { trees, queue, runAll } = keeper();
    const other = { positions: large.positions.slice(), indices: large.indices };
    let wanted = true, ready = 0;
    trees.ask(large.positions, large.indices, () => wanted, () => ready++);
    trees.ask(other.positions, other.indices, () => true, () => ready++);
    queue.shift()!();
    wanted = false;
    runAll();
    expect(ready).toBe(1);
    expect(trees.find(large.positions, large.indices)).toBeNull();
    expect(trees.find(other.positions, other.indices)).not.toBeNull();
  });
});
