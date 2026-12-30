// The chunks as the 3D view uses them (app/src/viewport/three-batch.ts), without a graphics card: who is in, who leaves at once, who waits. The picture is compared in
// the real program (tests/e2e/specs/viewport-batch.spec.ts).
import { describe, expect, it } from "vitest";
import { lights, uniform } from "three/tsl";
import * as THREE from "three/webgpu";
import type { SurfaceMaps } from "../../../app/src/viewport/three-surface.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { BodyBatches, type BatchWish } from "../../../app/src/viewport/three-batch.ts";
import { BodyMaterial, type ToneUniforms } from "../../../app/src/viewport/three-body-material.ts";
import { makeRoomUniforms } from "../../../app/src/viewport/three-glass.ts";

interface Body { id: number }

const tone: ToneUniforms = { enabled: uniform(1), exposure: uniform(1) };
const room = makeRoomUniforms();
const lightsNode = lights([]);
const material = (color: string): BodyMaterial => new BodyMaterial(tone, room, lightsNode, { color });

/** A body of one triangle with one edge line at `at`. */
function wishOf(body: Body, at: Vec3, colour = "#808080", change: Partial<NonNullable<BatchWish<Body>["mesh"]>> = {}): BatchWish<Body> {
  const positions = new Float32Array([at[0], at[1], at[2], at[0] + 1, at[1], at[2], at[0], at[1] + 1, at[2]]);
  return {
    body,
    bounds: { min: at, max: [at[0] + 1, at[1] + 1, at[2]] },
    mesh: { positions, normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2]), materials: [material(colour)], slotOf: null, shape: [positions], cut: false, ...change },
    edges: { positions: positions.slice(0, 6), cut: false },
    outlines: null,
  };
}

const bodies: Body[] = Array.from({ length: 10 }, (_, id) => ({ id }));
const make = (): BodyBatches<Body> => new BodyBatches<Body>({ tone, room, lights: lightsNode, parameters: {}, lineOrder: 1, hiddenLineOrder: 0 });
/** Chunks that follow the bodies, as in a view that draws single pictures. */
const makeFollowing = (): BodyBatches<Body> => new BodyBatches<Body>({ tone, room, lights: lightsNode, parameters: {}, lineOrder: 1, hiddenLineOrder: 0, follow: true });
const all = (batches: BodyBatches<Body>): number[] => bodies.filter((b) => batches.inMesh(b)).map((b) => b.id);
const meshes = (group: THREE.Group): THREE.Mesh[] => group.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).geometry?.getAttribute("hcRow") !== undefined);
const rowsOf = (m: THREE.Mesh): Set<number> => new Set(m.geometry.getAttribute("hcRow").array as Float32Array);

describe("bodies in chunks", () => {
  it("join only when there is time, and then share one mesh and one layer of lines", () => {
    const batches = make(), wishes = bodies.map((b) => wishOf(b, [b.id * 2, 0, 0]));
    batches.want(wishes);
    expect(all(batches)).toEqual([]);
    expect(batches.pending).toBe(true);
    expect(new Set(batches.build(Infinity))).toEqual(new Set(bodies));
    expect(batches.pending).toBe(false);
    expect(all(batches)).toEqual(bodies.map((b) => b.id));
    expect(bodies.every((b) => batches.inEdges(b) && !batches.inOutlines(b))).toBe(true);
    expect(batches.count).toBe(2);
    expect(rowsOf(meshes(batches.group)[0]!).size, "a row of the table for every body").toBe(10);
    batches.dispose();
  });

  it("a body that changes leaves at once, the others stay, and its chunk is made again without it", () => {
    const batches = make(), wishes = bodies.map((b) => wishOf(b, [b.id * 2, 0, 0]));
    batches.want(wishes);
    batches.build(Infinity);
    const changed = wishes.map((w, i) => (i === 3 ? wishOf(w.body, [6, 5, 0]) : w));
    batches.want(changed);
    expect(all(batches)).toEqual([0, 1, 2, 4, 5, 6, 7, 8, 9]);
    expect(batches.pending).toBe(true);
    expect(meshes(batches.group)[0]!.geometry.index!.count).toBe(27);
    batches.build(Infinity);
    expect(all(batches).length, "and it joins again later").toBe(10);
    expect(rowsOf(meshes(batches.group)[0]!).size).toBe(10);
    // One that may not be in a chunk any more (it became translucent) does not wait either.
    batches.want(changed.map((w, i) => (i === 5 ? { ...w, mesh: null, edges: null } : w)));
    expect(batches.inMesh(bodies[5]!)).toBe(false);
    expect(batches.pending).toBe(false);
    batches.dispose();
  });

  it("a new colour takes nobody out and makes no mesh again", () => {
    const batches = make(), wishes = bodies.map((b) => wishOf(b, [b.id * 2, 0, 0]));
    batches.want(wishes);
    batches.build(Infinity);
    const before = meshes(batches.group)[0];
    wishes[2]!.mesh!.materials[0]!.color.set("#ff0000");
    batches.want(wishes);
    expect(meshes(batches.group)[0]).toBe(before);
    expect(all(batches).length).toBe(10);
    batches.dispose();
  });

  it("cut bodies and bodies far apart are in chunks of their own; one that would be alone stays out", () => {
    const batches = make();
    batches.want(bodies.map((b) => wishOf(b, [b.id === 9 ? 50_000 : b.id * 2, 0, 0], "#808080", { cut: b.id < 3 })));
    batches.build(Infinity);
    expect(all(batches)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(meshes(batches.cutGroup).length).toBe(1);
    expect(meshes(batches.group).length).toBe(1);
    expect(batches.pending).toBe(false);
    batches.dispose();
    expect(batches.group.children.length + batches.cutGroup.children.length).toBe(0);
  });

  it("bodies with pictures share a chunk with those of the same pictures only, and it alone knows where on the body it draws", () => {
    const batches = make(), texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const maps = (across: number, color = texture): SurfaceMaps => ({ color, roughness: null, slope: null, tiling: { cos: 1, sin: 0, across, up: 1 }, relief: 0, strength: 1 });
    const wishes = bodies.map((b) => wishOf(b, [b.id * 2, 0, 0]));
    // 0 to 3 one picture in two sizes, 4 to 6 another one, 7 to 9 none.
    const other = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    wishes.forEach((w, i) => i < 7 && w.mesh!.materials[0]!.setSurface(i < 4 ? maps(i < 2 ? 1 : 2) : maps(1, other), 0, null));
    batches.want(wishes);
    batches.build(Infinity);
    expect(all(batches)).toEqual(bodies.map((b) => b.id));
    const chunks = meshes(batches.group);
    expect(chunks.map((m) => rowsOf(m).size).sort((a, b) => a - b)).toEqual([3, 3, 4]);
    expect(chunks.filter((m) => m.geometry.getAttribute("hcBodyPoint") !== undefined).map((m) => rowsOf(m).size).sort((a, b) => a - b)).toEqual([3, 4]);

    // Another size, turn or strength is another row of the table, so a slider does not take a body out of its chunk.
    const before = chunks[0]!.geometry;
    wishes[0]!.mesh!.materials[0]!.setSurface({ ...maps(5), relief: 0.2, strength: 0.4 }, 0, null);
    batches.want(wishes);
    expect(all(batches)).toEqual(bodies.map((b) => b.id));
    expect(meshes(batches.group)[0]!.geometry).toBe(before);
    // Without the other picture nothing holds on to its material.
    let freed = 0;
    for (const m of chunks) (m.material as THREE.Material).addEventListener("dispose", () => freed++);
    for (const w of wishes.slice(4, 7)) w.mesh!.materials[0]!.setSurface(null, 0, null);
    batches.want(wishes);
    batches.build(Infinity);
    expect(freed).toBe(1);
    batches.dispose();
  });

  it("say where the faces of a body are in the buffers of its chunk", () => {
    const batches = make();
    batches.want(bodies.map((b) => wishOf(b, [b.id * 2, 0, 0])));
    expect(batches.facesOf(bodies[0]!)).toBeNull();
    batches.build(Infinity);
    const corner = (b: Body): number => {
      const { geometry, position, start, count } = batches.facesOf(b)!;
      expect(count).toBe(3);
      return position.x + geometry.getAttribute("position").getX(geometry.index!.getX(start));
    };
    expect(bodies.map(corner)).toEqual(bodies.map((b) => b.id * 2));
    batches.want(bodies.filter((b) => b.id !== 2).map((b) => wishOf(b, [b.id * 2, 0, 0])));
    expect(batches.facesOf(bodies[2]!)).toBeNull();
    batches.dispose();
  });

  /** A body that keeps its arrays and is placed: an outline as well, so that all three parts are there. */
  const kept = bodies.map((b) => {
    const w = wishOf(b, [b.id * 2, 0, 0]), positions = w.edges!.positions, one = new Float32Array([1]);
    return { ...w, outlines: { candidates: { positions, normalsA: new Float32Array([0, 0, 1]), normalsB: new Float32Array([1, 0, 0]), heights: one, radii: one, reaches: one }, cut: false } } as BatchWish<Body>;
  });
  /** Lines are made with their first style. */
  const styled = (batches: BodyBatches<Body>): BodyBatches<Body> => {
    const style = { color: "#333333", width: 1, dash: [] };
    batches.setLineStyles(style, style, style);
    return batches;
  };
  const HALF = Math.SQRT1_2;
  /** A quarter turn about z, then to (100 + id, 5, 7). */
  const placed = (w: BatchWish<Body>): BatchWish<Body> => {
    const move: Vec3 = [100 + w.body.id, 5, 7], x = w.body.id * 2;
    return { ...w, at: { move, turn: [0, 0, HALF, HALF] }, bounds: { min: [move[0] - 1, move[1] + x, 7], max: [move[0], move[1] + x + 1, 7] } };
  };
  /** Everything a chunk draws, as numbers in the world. */
  const drawn = (batches: BodyBatches<Body>): Record<string, number[]> => {
    const out: Record<string, number[]> = {};
    batches.group.traverse((o) => {
      const m = o as THREE.Mesh, g = m.geometry;
      if (!g) return;
      const at = m.parent === batches.group ? m.position : m.parent!.position;
      for (const [name, a] of Object.entries(g.attributes)) {
        const point = name === "instanceStart" || name === "instanceEnd" || (name === "position" && g.getAttribute("hcRow") !== undefined);
        const key = `${name}${g.getAttribute("instanceNormalA") ? " of outlines" : ""}`;
        out[key] = Array.from({ length: a.count }, (_, i) => [a.getX(i) + (point ? at.x : 0), a.itemSize > 1 ? a.getY(i) + (point ? at.y : 0) : 0, a.itemSize > 2 ? a.getZ(i) + (point ? at.z : 0) : 0]).flat();
      }
    });
    return out;
  };

  it("a body that is moved leaves its chunk, unless the chunks follow: then the same buffers have it at its new place, like chunks made there", () => {
    const leaving = make();
    leaving.want(kept);
    leaving.build(Infinity);
    leaving.want(kept.map((w) => (w.body.id === 4 ? placed(w) : w)));
    expect(leaving.inMesh(bodies[4]!) || leaving.inEdges(bodies[4]!) || leaving.inOutlines(bodies[4]!)).toBe(false);
    leaving.dispose();

    for (const moves of [(id: number) => id === 4, () => true]) {
      const wishes = kept.map((w) => (moves(w.body.id) ? placed(w) : w));
      const batches = styled(makeFollowing()), there = styled(makeFollowing());
      batches.want(kept);
      batches.build(Infinity);
      const mesh = meshes(batches.group)[0]!, { geometry } = mesh;
      batches.want(wishes);
      expect(batches.pending).toBe(false);
      expect(meshes(batches.group)[0]!.geometry, "nothing is made again").toBe(geometry);
      there.want(wishes);
      there.build(Infinity);
      const a = drawn(batches), b = drawn(there);
      expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
      expect(Object.keys(a)).toEqual(expect.arrayContaining(["position", "normal", "instanceStart", "instanceEnd", "instanceStart of outlines", "instanceNormalA of outlines"]));
      for (const [name, values] of Object.entries(a)) values.forEach((v, i) => expect(v, `${name} ${i}`).toBeCloseTo(b[name]![i]!, 4));
      // The box the renderer leaves a chunk out by goes with the bodies.
      const box = geometry.boundingBox!.clone().translate(mesh.position), other = meshes(there.group)[0]!;
      expect(box.equals(other.geometry.boundingBox!.clone().translate(other.position))).toBe(true);
      // Back at rest it is what it was.
      batches.want(kept);
      const back = drawn(batches), rest = styled(makeFollowing());
      rest.want(kept);
      rest.build(Infinity);
      for (const [name, values] of Object.entries(drawn(rest))) values.forEach((v, i) => expect(back[name]![i], `${name} ${i}`).toBeCloseTo(v, 4));
      for (const x of [batches, there, rest]) x.dispose();
    }
  });

  it("draw the hidden lines and the depth passes of the see-through look while they are asked for, and let go of them", () => {
    const line = (color: string) => ({ color, width: 1, dash: [4, 3] });
    const batches = make(), phase = () => ({ distanceStart: new Float32Array(1), distanceEnd: new Float32Array([1]) });
    const wish = (b: Body, dash: boolean): BatchWish<Body> => {
      const w = wishOf(b, [b.id * 2, 0, 0]);
      return dash ? { ...w, edges: { ...w.edges!, dash: { center: { x: b.id * 2, y: 0, z: 0 }, phase } } } : w;
    };
    const ghost = { depth: material("#000000"), reset: material("#000000"), depthOrder: 0, resetOrder: 2.5 };
    const shown = { mesh: false, edges: true, outlines: true, hiddenEdges: true, hiddenOutlines: true, ghost };
    batches.setLineStyles(line("#111111"), line("#222222"), line("#333333"));
    batches.show(shown);
    const wishes = bodies.map((b) => wish(b, true));
    batches.want(wishes);
    batches.build(Infinity);
    expect(bodies.every((b) => batches.drawsHidden(b, "edges"))).toBe(true);
    expect(batches.group.children.filter((c) => c.visible), "two depth passes, the visible and the hidden lines").toHaveLength(4);
    batches.show({ mesh: true, edges: true, outlines: true });
    expect(batches.group.children.filter((c) => c.visible), "the faces and the visible lines").toHaveLength(2);
    expect(bodies.some((b) => batches.drawsHidden(b, "edges"))).toBe(false);
    expect(batches.group.children).toHaveLength(5);
    batches.freeHidden();
    expect(batches.group.children).toHaveLength(2);
    batches.dispose();
  });

  it("leave the hidden lines to the bodies when one of them brings no dashes", () => {
    const batches = make(), style = { color: "#333333", width: 1, dash: [4, 3] };
    batches.setLineStyles(style, style, style);
    batches.show({ mesh: true, edges: true, outlines: true, hiddenEdges: true });
    batches.want(bodies.map((b) => wishOf(b, [b.id * 2, 0, 0])));
    batches.build(Infinity);
    expect(bodies.some((b) => batches.drawsHidden(b, "edges"))).toBe(false);
    batches.dispose();
  });
});
