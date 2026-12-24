// One mesh for all places of a part (viewport/three-mesh-share.ts, the shared segments of three-lines.ts), without a graphics card: bodies with the same arrays
// draw the same buffers, what one lets go of stays for the others, and the last one frees it.
import { describe, expect, it, vi } from "vitest";
import type * as THREE from "three/webgpu";
import type { Placement } from "../../../app/src/assembly/placement.ts";
import { boxBody } from "../../../app/src/dev/viewport-sample.ts";
import { LineLayer } from "../../../app/src/viewport/three-lines.ts";
import { SharedMeshes } from "../../../app/src/viewport/three-mesh-share.ts";
import type { BodyData } from "../../../app/src/viewport/types.ts";

const PART = boxBody("b1@i1", [0, 0, 0], [4, 3, 2]);
const at = (x: number): Placement => ({ move: [x, 0, 0], turn: [0, 0, 0, 1] });
const places: BodyData[] = [PART, { ...PART, id: "b1@i2", at: at(10) }, { ...PART, id: "b1@i3", at: at(20), color: "#112233" }];
const disposals = (g: THREE.BufferGeometry): (() => number) => {
  const heard = vi.fn<() => void>();
  for (const a of [...Object.values(g.attributes), g.index!]) (a as THREE.BufferAttribute & { addEventListener?: unknown; onUploadCallback?: unknown }).dispose = heard;
  return () => heard.mock.calls.length;
};

describe("the mesh of a part", () => {
  it("is one for every body with the same arrays, whatever its place and colour", () => {
    const meshes = new SharedMeshes<string>();
    const [a, b, c] = places.map((p) => meshes.take(p));
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(meshes.count).toBe(1);
    const copy: BodyData = { ...PART, positions: PART.positions.slice() };
    expect(meshes.take(copy)).not.toBe(a);
    const first = a!.geometry(), second = b!.geometry();
    expect(first).not.toBe(second);
    expect(first.getAttribute("position")).toBe(second.getAttribute("position"));
    expect(first.index).toBe(second.index);
  });

  it("lives as long as a body draws it", () => {
    const meshes = new SharedMeshes<string>();
    const mesh = meshes.take(PART);
    const geometries = places.map((p) => {
      mesh.users.add(p.id);
      return mesh.geometry();
    });
    const freed = disposals(mesh.geometry());
    meshes.give(mesh, places[0]!.id, [geometries[0]]);
    meshes.give(mesh, places[2]!.id, [geometries[2]]);
    expect(freed()).toBe(0);
    expect(geometries[1]!.getAttribute("position")).toBeDefined();
    expect(meshes.take(PART)).toBe(mesh);
    meshes.give(mesh, places[1]!.id, [geometries[1]]);
    expect(freed()).toBeGreaterThan(0);
    expect(meshes.count).toBe(0);
    expect(meshes.take(PART)).not.toBe(mesh);
  });
});

describe("the lines of a part", () => {
  const geometryOf = (l: LineLayer): THREE.BufferGeometry => (l as unknown as { buffers: { geometry: THREE.BufferGeometry } }).buffers.geometry;
  const layer = () => new LineLayer({ positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0]), distanceStart: new Float32Array([0, 1]), distanceEnd: new Float32Array([1, 2]) }, { renderOrder: 1 });

  it("are drawn at a place by moving the layer, not its segments", () => {
    const here = layer(), there = LineLayer.sharing(here, { renderOrder: 1 });
    there.place(at(10));
    expect(geometryOf(there)).toBe(geometryOf(here));
    expect(there.center.x - here.center.x).toBeCloseTo(10, 6);
  });

  it("are freed with the last layer that draws them", () => {
    const here = layer(), there = LineLayer.sharing(here, { renderOrder: 1 });
    const heard = vi.fn<() => void>();
    geometryOf(here).addEventListener("dispose", heard);
    here.dispose();
    expect(heard).not.toHaveBeenCalled();
    there.dispose();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("have dash phases of their own where the view of them is another one", () => {
    const here = layer(), hidden = LineLayer.sharing(here, { renderOrder: 0 }), there = LineLayer.sharing(here, { renderOrder: 1 });
    const start = (l: LineLayer) => geometryOf(l).getAttribute("instanceStart");
    const phase = (l: LineLayer) => (geometryOf(l).getAttribute("instanceDistanceStart") as THREE.InterleavedBufferAttribute).getX(0);
    here.ownDashes([hidden]);
    here.setDashDistances(new Float32Array([7, 8]), new Float32Array([8, 9]));
    expect([phase(here), phase(hidden), phase(there)]).toEqual([7, 7, 0]);
    expect(start(here)).toBe(start(there));
    const freed = vi.fn<() => void>();
    geometryOf(there).addEventListener("dispose", freed);
    there.dispose();
    expect(freed, "the segments are still drawn").not.toHaveBeenCalled();
    here.dispose();
    hidden.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
  });
});
