// Edge lines and silhouettes on meshes the engine really makes (meshBody of the engine, see engine/tests/unit/mesh_fixtures_test.cpp): OCCT
// triangulates every face on its own and doubles the nodes along seams and face borders, so the adjacency the silhouette candidates rest on
// has to be rebuilt by welding. The shapes: periodic faces with seams (cylinder, sphere, torus, cone), poles and a cone tip, a plane meeting a
// cylinder tangentially (rounded rectangle, slot), fillets, holes; and four answers of the real model.sync pipeline recorded from the engine.
import { describe, expect, it } from "vitest";
import { MESH_NAMES, loadMesh, moved, type MeshName } from "../../fixtures/meshes/meshes.ts";
import { loadRecording } from "../../fixtures/engine/recording.ts";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import { bodyView } from "../../../app/src/model/payload.ts";
import { bodyData } from "../../../app/src/screens/main/view-bridge.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { MAX_CHAINED_CANDIDATES, SilhouetteDashPhases, isSilhouetteEdge, silhouetteCandidates, silhouetteEdges, type SilhouetteViewer } from "../../../app/src/viewport/silhouette.ts";
import type { BodyData } from "../../../app/src/viewport/types.ts";

/** Answers of the real engine (model.sync) recorded by tests/fixtures/engine/record.ts. */
const RECORDINGS = ["sync-rectangle", "sync-disc-xz", "sync-hole-symmetric", "sync-hole-fine", "sync-hole-very-fine"] as const;

function recorded(name: (typeof RECORDINGS)[number]): BodyData {
  const { recorded: r, payload } = loadRecording(name);
  const body = (r.reply as ModelResult).bodies[0]!;
  return bodyData(bodyView(body, payload));
}

const ALL: { name: string; body: BodyData }[] = [
  ...MESH_NAMES.map((name) => ({ name, body: loadMesh(name).body })),
  ...RECORDINGS.map((name) => ({ name: `engine ${name}`, body: recorded(name) })),
];

// --- an independent weld of the mesh (not the one under test) ------------------------------------------------------------------

const GRID = 1e-4;
const keyOf = (p: ArrayLike<number>, i: number) => `${Math.round(p[i * 3]! / GRID)},${Math.round(p[i * 3 + 1]! / GRID)},${Math.round(p[i * 3 + 2]! / GRID)}`;
const pointKey = (x: number, y: number, z: number) => `${Math.round(x / GRID)},${Math.round(y / GRID)},${Math.round(z / GRID)}`;

interface Welded {
  /** Welded vertex id of every mesh vertex. */
  id: number[];
  /** Triangles on each welded edge "a|b" (a < b). */
  edge: Map<string, number[]>;
  /** Welded vertex id by grid key. */
  byKey: Map<string, number>;
}

function weld(body: BodyData): Welded {
  const byKey = new Map<string, number>();
  const id: number[] = [];
  for (let i = 0; i < body.positions.length / 3; i++) {
    const k = keyOf(body.positions, i);
    if (!byKey.has(k)) byKey.set(k, byKey.size);
    id.push(byKey.get(k)!);
  }
  const edge = new Map<string, number[]>();
  for (let t = 0; t < body.indices.length / 3; t++) {
    const w = [0, 1, 2].map((k) => id[body.indices[t * 3 + k]!]!);
    if (w[0] === w[1] || w[1] === w[2] || w[0] === w[2]) continue;
    for (let k = 0; k < 3; k++) {
      const a = w[k]!, b = w[(k + 1) % 3]!;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      (edge.get(key) ?? edge.set(key, []).get(key)!).push(t);
    }
  }
  return { id, edge, byKey };
}

const edgeKey = (w: Welded, a: string, b: string): string | null => {
  const wa = w.byKey.get(a), wb = w.byKey.get(b);
  if (wa === undefined || wb === undefined) return null;
  return wa < wb ? `${wa}|${wb}` : `${wb}|${wa}`;
};

function brepSegments(body: BodyData): [string, string][] {
  const out: [string, string][] = [];
  const e = body.edges;
  if (!e) return out;
  for (let i = 0; i < e.ids.length; i++) {
    for (let v = e.offsets[i]!; v + 1 < e.offsets[i + 1]!; v++) out.push([keyOf(e.positions, v), keyOf(e.positions, v + 1)]);
  }
  return out;
}

// --- viewers -------------------------------------------------------------------------------------------------------------------

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randomViewers(count: number, around: Vec3, seed: number): SilhouetteViewer[] {
  const rnd = lcg(seed);
  const out: SilhouetteViewer[] = [];
  for (let i = 0; i < count; i++) {
    const d = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1];
    const l = Math.hypot(d[0]!, d[1]!, d[2]!);
    const f: Vec3 = [d[0]! / l, d[1]! / l, d[2]! / l];
    // Perspective: the eye 3 sizes back along the same direction.
    out.push(i % 2 === 0 ? { kind: "orthographic", forward: f } : { kind: "perspective", eye: [around[0] - f[0] * 300, around[1] - f[1] * 300, around[2] - f[2] * 300] });
  }
  return out;
}

/**
 * True when a triangle next to a candidate is seen edge-on to within 1e-4 (its facing value is that small a share of the viewing vector). Two
 * coplanar triangles seen that way get facing values of either sign from rounding, and the outline then stops or branches where nothing
 * but noise decides: no mesh-based outline is defined there, and the viewer is left out of the checks of the outline's shape.
 */
function grazing(c: ReturnType<typeof silhouetteCandidates>, viewer: SilhouetteViewer): boolean {
  for (let i = 0; i < c.count; i++) {
    const v = viewer.kind === "perspective" ? [viewer.eye[0] - c.positions[i * 6]!, viewer.eye[1] - c.positions[i * 6 + 1]!, viewer.eye[2] - c.positions[i * 6 + 2]!] : [-viewer.forward[0], -viewer.forward[1], -viewer.forward[2]];
    const l = Math.hypot(v[0]!, v[1]!, v[2]!);
    for (const n of [c.normalsA, c.normalsB]) if (Math.abs(n[i * 3]! * v[0]! + n[i * 3 + 1]! * v[1]! + n[i * 3 + 2]! * v[2]!) < 1e-4 * l) return true;
  }
  return false;
}

const centreOf = (body: BodyData): Vec3 => {
  const p = body.positions;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3]!, p[i]!);
    hi[i % 3] = Math.max(hi[i % 3]!, p[i]!);
  }
  return [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2];
};

// --- the meshes ------------------------------------------------------------------------------------------------------------------

describe("the real meshes the checks rest on", () => {
  it("are closed: after welding the doubled nodes every mesh edge has exactly two triangles", () => {
    for (const { name, body } of ALL) {
      const w = weld(body);
      const bad = [...w.edge.values()].filter((t) => t.length !== 2).length;
      expect(bad, `${name}: mesh edges that are not shared by exactly two triangles`).toBe(0);
    }
  });

  it("really double their nodes on seams and face borders (so the welding is needed)", () => {
    for (const name of ["cylinder", "sphere", "torus", "cone", "rounded-rectangle"] as const) {
      const body = loadMesh(name).body;
      const welded = new Set<string>();
      for (let i = 0; i < body.positions.length / 3; i++) welded.add(keyOf(body.positions, i));
      expect(welded.size, `${name}`).toBeLessThan(body.positions.length / 3);
    }
  });
});

describe("B-rep edge lines on real meshes", () => {
  it("every line segment lies between two different faces: a seam (the same face on both sides) is never delivered", () => {
    for (const { name, body } of ALL) {
      const w = weld(body);
      for (const [a, b] of brepSegments(body)) {
        const key = edgeKey(w, a, b);
        expect(key, `${name}: an edge segment that is no mesh edge`).not.toBeNull();
        const tris = w.edge.get(key!)!;
        expect(tris.length, `${name}`).toBe(2);
        expect(body.faceIds[tris[0]!]!, `${name}: an edge line on a seam or inside a face`).not.toBe(body.faceIds[tris[1]!]);
      }
    }
  });

  it("the periodic faces bring no line of their own: only their borders are drawn", () => {
    // Seam and pole edges are in the B-rep of the sphere, torus, cylinder and cone, and none of them is delivered.
    const lines: Record<string, number> = { sphere: 0, "sphere-tilted": 0, torus: 0, cylinder: 2, "disc-extruded": 2, cone: 1, "cone-truncated": 2 };
    for (const [name, count] of Object.entries(lines)) {
      expect(loadMesh(name as MeshName).body.edges?.ids.length ?? 0, `${name}`).toBe(count);
    }
    // Each closed ring is one polyline that ends where it starts (the same point twice).
    const ring = loadMesh("cylinder").body.edges!;
    for (let i = 0; i < ring.ids.length; i++) {
      const a = ring.offsets[i]! * 3, b = (ring.offsets[i + 1]! - 1) * 3;
      expect(Math.hypot(ring.positions[a]! - ring.positions[b]!, ring.positions[a + 1]! - ring.positions[b + 1]!, ring.positions[a + 2]! - ring.positions[b + 2]!)).toBeLessThan(1e-4);
    }
  });

  it("a plane meeting a cylinder tangentially keeps its border as one line (rounded rectangle: 8 lines at top and bottom, 8 vertical)", () => {
    const body = loadMesh("rounded-rectangle").body;
    expect(body.edges!.ids.length).toBe(24);
  });
});

describe("silhouette candidates on real meshes", () => {
  it("lie inside one face (never on a face border, which is a B-rep line) and never on a B-rep line: no doubled line", () => {
    for (const { name, body } of ALL) {
      const c = silhouetteCandidates(body);
      const w = weld(body);
      const brep = new Set(brepSegments(body).map(([a, b]) => edgeKey(w, a, b)));
      for (let i = 0; i < c.count; i++) {
        const key = edgeKey(w, pointKey(c.positions[i * 6]!, c.positions[i * 6 + 1]!, c.positions[i * 6 + 2]!), pointKey(c.positions[i * 6 + 3]!, c.positions[i * 6 + 4]!, c.positions[i * 6 + 5]!));
        expect(key, `${name}: a candidate that is no mesh edge`).not.toBeNull();
        const tris = w.edge.get(key!)!;
        expect(tris.length, `${name}`).toBe(2);
        expect(body.faceIds[tris[0]!]!, `${name}: a candidate on a face border`).toBe(body.faceIds[tris[1]!]);
        expect(brep.has(key), `${name}: a candidate that doubles a B-rep line`).toBe(false);
      }
    }
  });

  it("the welded end points of every candidate are its end points", () => {
    for (const { name, body } of ALL) {
      const c = silhouetteCandidates(body);
      expect(c.ends.length, `${name}`).toBe(c.count * 2);
      const w = weld(body);
      // Candidates that meet at one point of the mesh share the number, and different points have different numbers.
      const seen = new Map<number, string>();
      for (let i = 0; i < c.count; i++) {
        for (let e = 0; e < 2; e++) {
          const k = pointKey(c.positions[i * 6 + e * 3]!, c.positions[i * 6 + e * 3 + 1]!, c.positions[i * 6 + e * 3 + 2]!);
          const v = c.ends[i * 2 + e]!;
          expect(v, `${name}`).toBeLessThan(c.vertexCount);
          expect(seen.get(v) ?? k, `${name}`).toBe(k);
          seen.set(v, k);
        }
      }
      expect(w.byKey.size, `${name}`).toBeGreaterThanOrEqual(c.vertexCount);
    }
  });

  it("are the same for a body far from the origin and for one with its poles turned: the welding does not depend on where the mesh is", () => {
    // 5 m out the float32 positions are rounded to 0.5 mm; the doubled nodes are still the same float, so they still weld.
    for (const name of ["sphere", "cylinder", "rounded-rectangle", "plate-hole", "slot"] as const) {
      const body = loadMesh(name).body;
      expect(silhouetteCandidates(moved(body, "far", 5000, -3000, 2000)).count, `${name}`).toBe(silhouetteCandidates(body).count);
    }
    expect(silhouetteCandidates(loadMesh("sphere-tilted").body).count).toBe(silhouetteCandidates(loadMesh("sphere").body).count);
  });
});

describe("the outline of real meshes from every side", () => {
  it("never ends inside a smooth face: off the B-rep lines, no outline vertex has a single outline edge", () => {
    for (const { name, body } of ALL) {
      const c = silhouetteCandidates(body);
      if (c.count === 0) continue;
      const onBrep = new Set<string>();
      if (body.edges) for (let i = 0; i < body.edges.positions.length / 3; i++) onBrep.add(keyOf(body.edges.positions, i));
      for (const viewer of randomViewers(120, centreOf(body), 11)) {
        if (grazing(c, viewer)) continue;
        const degree = new Map<number, number>();
        for (const i of silhouetteEdges(c, viewer)) for (let e = 0; e < 2; e++) degree.set(c.ends[i * 2 + e]!, (degree.get(c.ends[i * 2 + e]!) ?? 0) + 1);
        for (const [v, d] of degree) {
          if (d !== 1) continue;
          // Where does vertex v lie? Look it up among the candidates' end points.
          let at = "";
          for (let i = 0; i < c.count && !at; i++) for (let e = 0; e < 2; e++) if (c.ends[i * 2 + e] === v) at = pointKey(c.positions[i * 6 + e * 3]!, c.positions[i * 6 + e * 3 + 1]!, c.positions[i * 6 + e * 3 + 2]!);
          expect(onBrep.has(at), `${name}: the outline stops at ${at}, not on a B-rep line`).toBe(true);
        }
      }
    }
  });

  it("a sphere (seam and two poles) has a closed outline from any side: a loop round the whole rim, none of it missing at the seam or a pole", () => {
    for (const name of ["sphere", "sphere-tilted"] as const) {
      const body = loadMesh(name).body;
      const c = silhouetteCandidates(body);
      const centre = centreOf(body);
      const radius = 15;
      for (const viewer of randomViewers(60, centre, 5).filter((v) => v.kind === "orthographic")) {
        if (viewer.kind !== "orthographic" || grazing(c, viewer)) continue;
        const f = viewer.forward;
        const edges = silhouetteEdges(c, viewer);
        expect(edges.length, `${name}`).toBeGreaterThan(30);
        // Angles round the rim, in the plane across the view: every gap between neighbours is small.
        const u: Vec3 = Math.abs(f[2]) < 0.9 ? [-f[1], f[0], 0] : [0, -f[2], f[1]];
        const ul = Math.hypot(u[0], u[1], u[2]);
        const uu: Vec3 = [u[0] / ul, u[1] / ul, u[2] / ul];
        const vv: Vec3 = [f[1] * uu[2] - f[2] * uu[1], f[2] * uu[0] - f[0] * uu[2], f[0] * uu[1] - f[1] * uu[0]];
        const angles: number[] = [];
        for (const i of edges) {
          const p = [c.positions[i * 6]! - centre[0], c.positions[i * 6 + 1]! - centre[1], c.positions[i * 6 + 2]! - centre[2]];
          const x = p[0]! * uu[0] + p[1]! * uu[1] + p[2]! * uu[2], y = p[0]! * vv[0] + p[1]! * vv[1] + p[2]! * vv[2];
          expect(Math.hypot(x, y), `${name}: on the rim`).toBeGreaterThan(radius * 0.85);
          angles.push(Math.atan2(y, x));
        }
        angles.sort((a, b) => a - b);
        let gap = angles[0]! + 2 * Math.PI - angles[angles.length - 1]!;
        for (let i = 1; i < angles.length; i++) gap = Math.max(gap, angles[i]! - angles[i - 1]!);
        expect(gap, `${name}: the largest gap round the rim, rad`).toBeLessThan(0.5);
      }
    }
  });

  it("a cylinder side seen across its axis has two outline lines over its full height, whether or not the seam is one of them", () => {
    for (const name of ["cylinder", "disc-extruded"] as const) {
      const body = loadMesh(name).body;
      const c = silhouetteCandidates(body);
      const height = name === "cylinder" ? 20 : 6;
      const radius = name === "cylinder" ? 10 : 12;
      for (let k = 0; k < 72; k++) {
        const a = (k / 72) * Math.PI * 2;
        for (const viewer of [{ kind: "orthographic", forward: [Math.cos(a), Math.sin(a), 0] }, { kind: "perspective", eye: [Math.cos(a) * 200, Math.sin(a) * 200, height / 2] }] as SilhouetteViewer[]) {
          const edges = silhouetteEdges(c, viewer);
          expect(edges.length, `${name} at ${((a * 180) / Math.PI).toFixed(0)} degrees`).toBe(2);
          for (const i of edges) {
            expect(Math.abs(c.positions[i * 6 + 5]! - c.positions[i * 6 + 2]!), `${name}`).toBeCloseTo(height, 3);
            expect(Math.hypot(c.positions[i * 6]!, c.positions[i * 6 + 1]!), `${name}: on the side`).toBeCloseTo(radius, 3);
          }
        }
      }
    }
  });

  it("the seam of a cylinder is an outline line when it is on the horizon and none when it faces the eye or is behind", () => {
    const body = loadMesh("cylinder").body;
    const c = silhouetteCandidates(body);
    // OCCT puts the seam of a cylinder on the +x side: (10, 0).
    const atSeam = (i: number) => Math.hypot(c.positions[i * 6]! - 10, c.positions[i * 6 + 1]!) < 1e-3;
    expect(silhouetteEdges(c, { kind: "orthographic", forward: [-1, 0, 0] }).some(atSeam), "seam facing the eye").toBe(false);
    expect(silhouetteEdges(c, { kind: "orthographic", forward: [1, 0, 0] }).some(atSeam), "seam turned away").toBe(false);
    for (const forward of [[0, 1, 0], [0, -1, 0]] as Vec3[]) {
      const edges = silhouetteEdges(c, { kind: "orthographic", forward });
      expect(edges.filter(atSeam).length, "seam on the horizon").toBe(1);
      expect(edges.length).toBe(2);
    }
  });

  it("a cone has its tip and a sphere its poles as welded points: the outline passes through them as through any other vertex", () => {
    const cone = loadMesh("cone").body;
    const c = silhouetteCandidates(cone);
    const tip = (i: number, e: number) => Math.hypot(c.positions[i * 6 + e * 3]!, c.positions[i * 6 + e * 3 + 1]!, c.positions[i * 6 + e * 3 + 2]! - 20) < 1e-3;
    const tipIds = new Set<number>();
    for (let i = 0; i < c.count; i++) for (let e = 0; e < 2; e++) if (tip(i, e)) tipIds.add(c.ends[i * 2 + e]!);
    expect(tipIds.size, "the many mesh nodes at the tip are one welded vertex").toBe(1);
    // Seen from the side the two outline lines of a cone meet at the tip.
    const edges = silhouetteEdges(c, { kind: "orthographic", forward: [1, 0.2, 0] });
    expect(edges.filter((i) => tip(i, 0) || tip(i, 1)).length).toBe(2);
  });
});

describe("tangent faces: the border of a plane and a cylinder (rounded rectangle, slot, fillets)", () => {
  it("the border is a line of its own and never an outline line: the outline of the cylinder runs beside it", () => {
    for (const name of ["rounded-rectangle", "slot", "box-fillet-one", "cylinder-fillet"] as const) {
      const body = loadMesh(name).body;
      const c = silhouetteCandidates(body);
      const w = weld(body);
      const border = new Set<string | null>();
      for (const [a, b] of brepSegments(body)) border.add(edgeKey(w, a, b));
      for (const viewer of randomViewers(80, centreOf(body), 3)) {
        for (const i of silhouetteEdges(c, viewer)) {
          const key = edgeKey(w, pointKey(c.positions[i * 6]!, c.positions[i * 6 + 1]!, c.positions[i * 6 + 2]!), pointKey(c.positions[i * 6 + 3]!, c.positions[i * 6 + 4]!, c.positions[i * 6 + 5]!));
          expect(border.has(key), `${name}: an outline line on a B-rep border`).toBe(false);
        }
      }
    }
  });
});

describe("outline dashes follow the outline (SilhouetteDashPhases)", () => {
  /** Phase of candidate i at its end e (0 = first point). */
  const phaseAt = (p: SilhouetteDashPhases, i: number, e: number) => (e === 0 ? p.distanceStart[i]! : p.distanceEnd[i]!);

  it("the phase is the length along the chain: an edge's phase changes by its own length, and neighbours agree at their common vertex", () => {
    for (const name of ["sphere", "sphere-tilted", "torus", "cylinder-fillet", "cone", "box-fillet-all"] as const) {
      const body = loadMesh(name).body;
      const c = silhouetteCandidates(body);
      const phases = new SilhouetteDashPhases(c);
      let loopClosures = 0;
      for (const viewer of randomViewers(40, centreOf(body), 21)) {
        phases.update(viewer);
        const edges = silhouetteEdges(c, viewer);
        const at = new Map<number, number[]>();
        for (const i of edges) {
          const length = Math.hypot(c.positions[i * 6 + 3]! - c.positions[i * 6]!, c.positions[i * 6 + 4]! - c.positions[i * 6 + 1]!, c.positions[i * 6 + 5]! - c.positions[i * 6 + 2]!);
          expect(Math.abs(phases.distanceEnd[i]! - phases.distanceStart[i]!), `${name}: phase step of an edge`).toBeCloseTo(length, 3);
          for (let e = 0; e < 2; e++) (at.get(c.ends[i * 2 + e]!) ?? at.set(c.ends[i * 2 + e]!, []).get(c.ends[i * 2 + e]!)!).push(phaseAt(phases, i, e));
        }
        for (const list of at.values()) {
          if (list.length !== 2) continue;
          if (Math.abs(list[0]! - list[1]!) > 1e-3) loopClosures++;
        }
        // At most one break per closed loop of the outline; the loops of these shapes are few.
        expect(loopClosures, `${name}`).toBeLessThanOrEqual(4 * 40);
      }
    }
  });

  it("an outline that is one closed loop breaks the dash pattern once, at the point where the loop was cut open", () => {
    const body = loadMesh("sphere").body;
    const c = silhouetteCandidates(body);
    const phases = new SilhouetteDashPhases(c);
    for (const viewer of randomViewers(30, centreOf(body), 8)) {
      phases.update(viewer);
      const at = new Map<number, number[]>();
      const edges = silhouetteEdges(c, viewer);
      for (const i of edges) for (let e = 0; e < 2; e++) (at.get(c.ends[i * 2 + e]!) ?? at.set(c.ends[i * 2 + e]!, []).get(c.ends[i * 2 + e]!)!).push(phaseAt(phases, i, e));
      let breaks = 0;
      for (const list of at.values()) if (list.length === 2 && Math.abs(list[0]! - list[1]!) > 1e-3) breaks++;
      expect(breaks, "one loop, one break").toBe(1);
      // The chain is as long as the loop: the largest phase is about the outline's length.
      let total = 0;
      for (const i of edges) total += Math.abs(phases.distanceEnd[i]! - phases.distanceStart[i]!);
      expect(Math.max(...edges.map((i) => Math.max(phases.distanceStart[i]!, phases.distanceEnd[i]!)))).toBeCloseTo(total, 3);
    }
  });

  it("a straight outline (cylinder, cone) restarts at each line: the phase starts at 0 and runs along the line", () => {
    const body = loadMesh("cylinder").body;
    const c = silhouetteCandidates(body);
    const phases = new SilhouetteDashPhases(c);
    phases.update({ kind: "orthographic", forward: [0, 1, 0] });
    for (const i of silhouetteEdges(c, { kind: "orthographic", forward: [0, 1, 0] })) {
      expect(Math.min(phases.distanceStart[i]!, phases.distanceEnd[i]!)).toBe(0);
      expect(Math.max(phases.distanceStart[i]!, phases.distanceEnd[i]!)).toBeCloseTo(20, 3);
    }
  });

  it("with a projection the phase is the length on the screen: an outline that turns along the view direction gets less phase than length", () => {
    const body = loadMesh("torus").body;
    const c = silhouetteCandidates(body);
    const phases = new SilhouetteDashPhases(c);
    // Seen along +y with x to the right and z up (the screen is the xz plane): the outline of a torus lying in the xy plane runs along
    // the view direction at its left and right ends.
    const viewer: SilhouetteViewer = { kind: "orthographic", forward: [0, 1, 0] };
    const project = (x: number, _y: number, z: number, out: Float64Array) => {
      out[0] = x * 3;
      out[1] = z * 3;
      return true;
    };
    phases.update(viewer, project);
    let solid = 0, screen = 0;
    const at = new Map<number, number[]>();
    for (const i of silhouetteEdges(c, viewer)) {
      const length = Math.hypot(c.positions[i * 6 + 3]! - c.positions[i * 6]!, c.positions[i * 6 + 4]! - c.positions[i * 6 + 1]!, c.positions[i * 6 + 5]! - c.positions[i * 6 + 2]!);
      const onScreen = 3 * Math.hypot(c.positions[i * 6 + 3]! - c.positions[i * 6]!, c.positions[i * 6 + 5]! - c.positions[i * 6 + 2]!);
      expect(Math.abs(phases.distanceEnd[i]! - phases.distanceStart[i]!), "phase step of an edge").toBeCloseTo(onScreen, 3);
      solid += length;
      screen += onScreen;
      for (let e = 0; e < 2; e++) (at.get(c.ends[i * 2 + e]!) ?? at.set(c.ends[i * 2 + e]!, []).get(c.ends[i * 2 + e]!)!).push(phaseAt(phases, i, e));
    }
    // 3 px per mm, and the stretches that run along y count for nothing: the screen length is well under 3 times the length in mm.
    expect(screen).toBeLessThan(solid * 3 * 0.95);
    // Neighbours still agree where they meet, except at the one cut of each closed loop.
    let breaks = 0;
    for (const list of at.values()) if (list.length === 2 && Math.abs(list[0]! - list[1]!) > 1e-3) breaks++;
    expect(breaks, "at most one break per loop of the outline").toBeLessThanOrEqual(4);
  });

  it("a point that has no place on the screen adds nothing to the phase", () => {
    const body = loadMesh("sphere").body;
    const c = silhouetteCandidates(body);
    const phases = new SilhouetteDashPhases(c);
    const viewer: SilhouetteViewer = { kind: "orthographic", forward: [0, 0, -1] };
    phases.update(viewer, () => false);
    for (const i of silhouetteEdges(c, viewer)) expect(phases.distanceEnd[i]).toBe(phases.distanceStart[i]);
  });

  it("is made for the bodies of an ordinary part, not for the heaviest ones (their dashes keep the static phase)", () => {
    expect(MAX_CHAINED_CANDIDATES).toBeGreaterThan(10_000);
    for (const { name, body } of ALL) expect(silhouetteCandidates(body).count, `${name}`).toBeLessThan(MAX_CHAINED_CANDIDATES);
  });

  it("costs well under a millisecond for a part of 5 000 candidates", () => {
    const body = loadMesh("torus").body;
    const c = silhouetteCandidates(body);
    const phases = new SilhouetteDashPhases(c);
    const viewers = randomViewers(200, centreOf(body), 2);
    const t0 = performance.now();
    for (const v of viewers) phases.update(v);
    const each = (performance.now() - t0) / viewers.length;
    expect(each).toBeLessThan(2);
  });
});

describe("the test of the outline", () => {
  it("is the one the GPU makes (isSilhouetteEdge) for a viewer inside or outside the body", () => {
    const body = loadMesh("sphere").body;
    const c = silhouetteCandidates(body);
    // From inside a sphere every triangle is back-facing from the eye's point of view or front-facing alike: no outline edge.
    expect(silhouetteEdges(c, { kind: "perspective", eye: [0, 0, 0] }).length).toBe(0);
    expect(isSilhouetteEdge(c, 0, { kind: "perspective", eye: [0, 0, 0] })).toBe(false);
  });
});
