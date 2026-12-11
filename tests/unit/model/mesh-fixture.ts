// Documents with mesh steps and small mesh files for the tests.
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument, MeshImportFeature } from "../../../app/src/document/types.ts";

/** A checksum that only has the right form. */
export const sum = (letter: string): string => letter.repeat(64);

export const at = (x: number, y = 0, z = 0): MeshImportFeature["placement"] => ({ x: { value: x, unit: "mm" }, y: { value: y, unit: "mm" }, z: { value: z, unit: "mm" } });

export function meshStep(id: string, checksum: string, patch: Partial<MeshImportFeature> = {}): MeshImportFeature {
  return { id, type: "meshImport", name: `Netz ${id}`, component: "root", checksum, format: "stl", unit: "mm", placement: at(0), body: `b${id.slice(1)}`, ...patch };
}

export function meshDocument(steps: readonly MeshImportFeature[]): HalfCubeDocument {
  const doc = createEmptyDocument({ rootName: "Root", documentId: "00000000-0000-4000-8000-000000000001" });
  return {
    ...doc,
    nextId: 1000,
    timeline: [...steps],
    components: doc.components.map((c) => ({ ...c, bodies: steps.map((s) => ({ id: s.body, name: s.body, createdBy: s.id, visible: true })) })),
  };
}

type P = readonly [number, number, number];

/** The triangles of a box from 0 to the size, facing outwards. */
export function boxTriangles(x: number, y: number, z: number): [P, P, P][] {
  const p = (i: number): P => [i & 1 ? x : 0, i & 2 ? y : 0, i & 4 ? z : 0];
  const faces = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]] as const;
  return faces.flatMap(([a, b, c, d]): [P, P, P][] => [[p(a), p(b), p(c)], [p(a), p(c), p(d)]]);
}

export function binaryStl(triangles: readonly (readonly [P, P, P])[]): Uint8Array {
  const bytes = new Uint8Array(84 + 50 * triangles.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, triangles.length, true);
  triangles.forEach((t, k) => t.forEach((p, i) => p.forEach((v, j) => view.setFloat32(84 + 50 * k + 12 + 12 * i + 4 * j, v, true))));
  return bytes;
}

export function objText(triangles: readonly (readonly [P, P, P])[]): Uint8Array {
  const lines = [...triangles.flatMap((t) => t.map((p) => `v ${p.join(" ")}`)), ...triangles.map((_, k) => `f ${3 * k + 1} ${3 * k + 2} ${3 * k + 3}`)];
  return new TextEncoder().encode(lines.join("\n"));
}
