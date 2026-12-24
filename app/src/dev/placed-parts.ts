// The demo page's parts at several places, for the tests of the 3D view (viewport-placed.spec.ts and viewport-perf.spec.ts): the same parts either the way the
// program shows them (one mesh, a placement per place) or with every point moved by the processor beforehand, which is what the picture is measured against.
import type { Placement } from "../assembly/placement.ts";
import { bakedBody } from "../viewport/placed-content.ts";
import type { ViewState } from "../viewport/camera.ts";
import type { BodyData, Viewport } from "../viewport/types.ts";
import { boxBody, cylinderBody, torusBody } from "./viewport-sample.ts";

export type PartShape = "box" | "drum" | "ring" | "screw";
export interface PlacedPart {
  id: string;
  /** Parts with the same shape are one mesh ("placed"); a number behind it makes it a mesh of its own ("box2"). */
  shape: string;
  move: [number, number, number];
  turn: [number, number, number, number];
  color?: string;
  opacity?: number;
}
export type PartWay = "placed" | "baked";

/** A screw along Z: a threaded shank of `round` by `along` pieces as one face, and a round head. */
export function screwBody(id: string, round = 64, along = 160): BodyData {
  const ring = round + 1;
  const positions = new Float32Array(ring * (along + 1) * 3), normals = new Float32Array(positions.length);
  const radius = 4, depth = 0.6, pitch = 1.25, length = 25;
  const at = (a: number, z: number): number => radius - depth * Math.abs(2 * ((((z / pitch - a) % 1) + 1) % 1) - 1);
  for (let j = 0; j <= along; j++) {
    for (let i = 0; i <= round; i++) {
      const a = i / round, z = (j / along) * length, r = at(a, z), k = (j * ring + i) * 3;
      const x = Math.cos(a * 2 * Math.PI), y = Math.sin(a * 2 * Math.PI);
      const slope = (at(a, z + 0.01) - at(a, z - 0.01)) / 0.02, n = Math.hypot(1, slope);
      positions.set([r * x, r * y, z], k);
      normals.set([x / n, y / n, -slope / n], k);
    }
  }
  const indices: number[] = [];
  for (let j = 0; j < along; j++) for (let i = 0; i < round; i++) {
    const a = j * ring + i;
    indices.push(a, a + 1, a + ring + 1, a, a + ring + 1, a + ring);
  }
  const head = cylinderBody(id, [0, 0], 7, length, length + 5, round);
  const join = (a: Float32Array, b: ArrayLike<number>): Float32Array => {
    const out = new Float32Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  };
  const first = positions.length / 3;
  return {
    id,
    positions: join(positions, head.positions),
    normals: join(normals, head.normals),
    indices: new Uint32Array([...indices, ...Array.from(head.indices, (i) => i + first)]),
    faceIds: new Uint32Array([...Array.from({ length: indices.length / 3 }, () => 3), ...head.faceIds]),
    edges: head.edges!,
  };
}

const shapes = new Map<string, BodyData>();
function shapeOf(name: string): BodyData {
  const known = shapes.get(name);
  if (known) return known;
  const kind = name.replace(/\d+$/, "") as PartShape, n = Number(name.slice(kind.length) || 0);
  const made =
    kind === "box" ? boxBody(name, [-20 - (n % 7), -12, -8], [20, 12, 8 + (n % 5)]) : kind === "drum" ? cylinderBody(name, [0, 0], 14 + (n % 6), -10, 18) : kind === "ring" ? torusBody(name, [0, 0, 0], 18, 5 + (n % 3), 96, 32) : screwBody(name);
  shapes.set(name, made);
  return made;
}

const placementOf = (p: Pick<PlacedPart, "move" | "turn">): Placement => ({ move: p.move, turn: p.turn });

export function partBody(part: PlacedPart, way: PartWay): BodyData {
  const { positions, normals, indices, faceIds, edges, vertices } = shapeOf(part.shape);
  const body: BodyData = {
    id: part.id,
    positions,
    normals,
    indices,
    faceIds,
    ...(edges ? { edges } : {}),
    ...(vertices ? { vertices } : {}),
    ...(part.color ? { color: part.color } : {}),
    ...(part.opacity === undefined ? {} : { opacity: part.opacity }),
    at: placementOf(part),
  };
  return way === "placed" ? body : bakedBody(body);
}

export interface MoveCost {
  /** Handing the new place over, on the main thread. */
  handOverMs: number[];
  cpuMs: number[];
  gpuMs: (number | null)[];
  wallMs: number[];
}

export interface PartsHandle {
  set(parts: readonly PlacedPart[], way: PartWay): void;
  /** The placements of setLivePlacements; null: every part back to its own. */
  live(places: readonly Pick<PlacedPart, "id" | "move" | "turn">[] | null): void;
  /** One part goes along a path of `frames` steps, frame by frame: with a live placement, or as a new mesh with moved points. It stays where it ends up (live(null)). */
  moveCost(parts: readonly PlacedPart[], id: string, frames: number, way: PartWay): Promise<MoveCost>;
  triangles(parts: readonly PlacedPart[]): number;
}

export function makePartsHandle(viewport: Viewport): PartsHandle {
  const hooks = viewport as unknown as { perfFrames(path: readonly ViewState[]): Promise<{ cpuMs: number[]; wallMs: number[]; gpuMs: (number | null)[] }> };
  const bodies = new Map<string, BodyData>();
  const set = (parts: readonly PlacedPart[], way: PartWay): void => viewport.setBodies(parts.map((p) => partBody(p, way)));
  return {
    set,
    live: (places) => viewport.setLivePlacements(places && new Map(places.map((p) => [p.id, placementOf(p)]))),
    triangles: (parts) => parts.reduce((n, p) => n + shapeOf(p.shape).indices.length / 3, 0),
    moveCost: async (parts, id, frames, way) => {
      const out: MoveCost = { handOverMs: [], cpuMs: [], gpuMs: [], wallMs: [] };
      bodies.clear();
      for (const p of parts) bodies.set(p.id, partBody(p, way));
      const moving = parts.find((p) => p.id === id)!;
      const view = viewport.getView();
      for (let i = 0; i < frames; i++) {
        const t = ((i + 1) / frames) * 2 * Math.PI;
        const turn: [number, number, number, number] = [0, 0, Math.sin(t / 2), Math.cos(t / 2)];
        const now: PlacedPart = { ...moving, move: [moving.move[0] + 30 * Math.sin(t), moving.move[1] + 20 * t, moving.move[2] + 15], turn };
        const t0 = performance.now();
        if (way === "placed") viewport.setLivePlacements(new Map([[id, placementOf(now)]]));
        else {
          bodies.set(id, partBody(now, way));
          viewport.setBodies([...bodies.values()]);
        }
        out.handOverMs.push(performance.now() - t0);
        const frame = await hooks.perfFrames([view]);
        out.cpuMs.push(frame.cpuMs[0]!);
        out.gpuMs.push(frame.gpuMs[0] ?? null);
        out.wallMs.push(frame.wallMs[0]!);
      }
      return out;
    },
  };
}
