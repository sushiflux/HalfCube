// Boxes as the engine answers them, with named faces, corners and one edge, to put lamps on.
import type { Placement } from "../../../app/src/assembly/placement.ts";
import type { HalfCubeDocument, Lamp } from "../../../app/src/document/types.ts";
import type { LampBody } from "../../../app/src/lights/lamp-geometry.ts";
import type { LightChange, LightEdited } from "../../../app/src/lights/light-edit.ts";
import { withLightChange } from "../../../app/src/lights/light-edit.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { boxView } from "../render/helpers.ts";

type P = [number, number, number];

/** The faces are `<step>:side0` (top) to 5, the corners `<step>:v0` to 7 (bit 0: x, 1: y, 2: z), the edge `<step>:edge` the front one of the top. `suffix`: behind every name. */
export function lampBox(id: string, at: P, size: P, step = "f1", suffix = ""): BodyView {
  const view = boxView(id, at, size);
  const corner = (k: number): P => [at[0] + (k & 1 ? size[0] : 0), at[1] + (k & 2 ? size[1] : 0), at[2] + (k & 4 ? size[2] : 0)];
  return {
    ...view,
    faces: view.faces.map((_, i) => ({ name: `${step}:side${i}${suffix}`, triangleStart: 2 * i, triangleCount: 2 })),
    vertices: Array.from({ length: 8 }, (_, k) => ({ name: `${step}:v${k}${suffix}`, point: { x: corner(k)[0], y: corner(k)[1], z: corner(k)[2] } })),
    edges: [{ name: `${step}:edge${suffix}`, pointStart: 0, pointCount: 2, curve: "line" }],
    mesh: { ...view.mesh, edgePoints: Float64Array.from([...corner(4), ...corner(5)]) },
  } as unknown as BodyView;
}

/** The body moved as a whole: what the engine answers for a body after a move step. */
export function movedBox(view: BodyView, point: (p: P) => P, turn: (n: P) => P = (n) => n): BodyView {
  const each = (values: ArrayLike<number>, f: (p: P) => P): number[] => Array.from({ length: values.length / 3 }, (_, i) => f([values[3 * i]!, values[3 * i + 1]!, values[3 * i + 2]!])).flat();
  const { vertices = [] } = view;
  const mesh = { ...view.mesh, positions: Float64Array.from(each(view.mesh.positions, point)), normals: Float32Array.from(each(view.mesh.normals, turn)), edgePoints: Float64Array.from(each(view.mesh.edgePoints, point)) };
  return { ...view, mesh, vertices: vertices.map((v) => { const [x, y, z] = point([v.point.x, v.point.y, v.point.z]); return { ...v, point: { x, y, z } }; }) };
}

export const mapOf = (...bodies: BodyView[]): ReadonlyMap<string, LampBody & BodyView> => new Map(bodies.map((b) => [b.id, b]));
export const xyz = (x: number, y: number, z: number) => ({ x, y, z });
export const at = (move: P, turn: Placement["turn"] = [0, 0, 0, 1]): Placement => ({ move, turn });
/** A quarter turn about the vertical, counter-clockwise from above. */
export const QUARTER: Placement["turn"] = [0, 0, Math.SQRT1_2, Math.SQRT1_2];

let next = 500;
/** The change made to a document, as the preview does it. */
export function changed(doc: HalfCubeDocument, bodies: ReadonlyMap<string, LampBody>, change: LightChange): LightEdited {
  const edit = withLightChange(doc, bodies, change, (letter) => `${letter}${next++}`);
  if (!edit.ok) throw new Error(JSON.stringify(edit));
  return edit;
}
export const lampOf = (edit: LightEdited): Lamp => edit.doc.lamps!.find((l) => l.id === edit.id)!;
