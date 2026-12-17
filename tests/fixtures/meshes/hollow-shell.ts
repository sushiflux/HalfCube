// A round shell (a tube) whose inner wall is triangulated as irregularly as a free-form face is: the vertices lie exactly on the wall but not in
// rows, so the triangles beside an edge are sometimes almost coplanar and the edge reports a nearly flat surface. The outline of that wall is
// never visible from outside: the outer wall covers it. Used by the unit tests of the outline (outline-ribbon.test.ts) and by the pixel tests
// (edges-contour.spec.ts).
import type { BodyData } from "../../../app/src/viewport/types.ts";

export const SHELL_FACES = { outer: 0, inner: 1, top: 2, bottom: 3 } as const;

export interface HollowShellOptions {
  outer: number;
  inner: number;
  height: number;
  /** Triangle strips around and along the walls. */
  around: number;
  along: number;
  /** How far a vertex of the inner wall lies from its place in the grid, as a share of a cell. */
  jitter: number;
  color?: string;
}

export function hollowShell(id: string, o: HollowShellOptions): BodyData {
  let seed = 20261;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  const positions: number[] = [], normals: number[] = [], indices: number[] = [], faceIds: number[] = [];
  const add = (x: number, y: number, z: number, nx: number, ny: number, nz: number): number => {
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    return positions.length / 3 - 1;
  };
  const triangle = (face: number, a: number, b: number, c: number) => {
    indices.push(a, b, c);
    faceIds.push(face);
  };
  const wall = (face: number, radius: number, side: 1 | -1, jitter: number) => {
    const rows: number[][] = [];
    for (let j = 0; j <= o.along; j++) {
      const free = j > 0 && j < o.along ? jitter : 0;
      const row: number[] = [];
      for (let i = 0; i < o.around; i++) {
        const angle = ((i + free * random()) / o.around) * 2 * Math.PI, z = ((j + free * random()) / o.along) * o.height;
        row.push(add(radius * Math.cos(angle), radius * Math.sin(angle), z, side * Math.cos(angle), side * Math.sin(angle), 0));
      }
      rows.push(row);
    }
    for (let j = 0; j < o.along; j++) {
      for (let i = 0; i < o.around; i++) {
        const next = (i + 1) % o.around;
        const a = rows[j]![i]!, b = rows[j]![next]!, c = rows[j + 1]![next]!, d = rows[j + 1]![i]!;
        if (side > 0) {
          triangle(face, a, b, c);
          triangle(face, a, c, d);
        } else {
          triangle(face, a, c, b);
          triangle(face, a, d, c);
        }
      }
    }
  };
  wall(SHELL_FACES.outer, o.outer, 1, 0);
  wall(SHELL_FACES.inner, o.inner, -1, o.jitter);
  for (const [face, z, side] of [[SHELL_FACES.top, o.height, 1], [SHELL_FACES.bottom, 0, -1]] as const) {
    const ring = (radius: number) => Array.from({ length: o.around }, (_, i) => add(radius * Math.cos((i / o.around) * 2 * Math.PI), radius * Math.sin((i / o.around) * 2 * Math.PI), z, 0, 0, side));
    const outer = ring(o.outer), inner = ring(o.inner);
    for (let i = 0; i < o.around; i++) {
      const next = (i + 1) % o.around;
      if (side > 0) {
        triangle(face, outer[i]!, outer[next]!, inner[next]!);
        triangle(face, outer[i]!, inner[next]!, inner[i]!);
      } else {
        triangle(face, outer[i]!, inner[next]!, outer[next]!);
        triangle(face, outer[i]!, inner[i]!, inner[next]!);
      }
    }
  }
  return { id, positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices), faceIds: Uint32Array.from(faceIds), ...(o.color ? { color: o.color } : {}) };
}

/** The triangles of `body` for which `keep` is true (asked with the triangle's number), as a body of its own with the same vertices. */
export function someTriangles(body: BodyData, keep: (triangle: number) => boolean): BodyData {
  const indices: number[] = [], faceIds: number[] = [];
  for (let t = 0; t < body.faceIds.length; t++) {
    if (!keep(t)) continue;
    indices.push(body.indices[t * 3]!, body.indices[t * 3 + 1]!, body.indices[t * 3 + 2]!);
    faceIds.push(body.faceIds[t]!);
  }
  return { ...body, indices: Uint32Array.from(indices), faceIds: Uint32Array.from(faceIds) };
}
