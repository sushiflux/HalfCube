// What the filled views of a sheet are made from, before anything is calculated: which bodies where and in which colours, how many points, which meshes, and the
// name of the picture. Pure functions.
import { allBodies } from "../../document/body-transparency.ts";
import type { HalfCubeDocument, OccurrencePlace } from "../../document/types.ts";
import type { DrawingBox } from "../../engine/generated/protocol.ts";
import { effectiveAppearance, faceLooksByIndex, PLAIN_LOOK } from "../../materials/appearance.ts";
import type { BodyView } from "../../model/editors.ts";
import type { FineMesh } from "../../render/scene.ts";
import type { ShownEntry } from "../shown.ts";
import type { ShadeBody, ShadeMesh, ShadeRequest } from "../types.ts";
import type { ViewBasis } from "../viewspace.ts";
import { SHADE_DISPLAY_MESH_UP_TO, SHADE_LIMITS, shadeSizes } from "./limits.ts";

/** One filled view as the sheet shows it. */
export interface ShadeViewInput {
  readonly basis: ViewBasis;
  /** The outline of its lines. */
  readonly box: DrawingBox;
  /** mm of paper per mm of the model. */
  readonly factor: number;
  /** The shown bodies where they are drawn: those of an exploded view moved apart. */
  readonly entries: readonly ShownEntry[];
  /** Places in `entries` that the view leaves out or that its lines could not be made of. */
  readonly skip?: ReadonlySet<number>;
}

export interface ShadePart {
  readonly body: BodyView;
  readonly place?: OccurrencePlace;
  readonly color: string;
  readonly faceColors?: ReadonlyMap<number, string>;
}

export interface ShadePlan {
  /** Stands for everything the picture follows from: the same key, the same bytes. */
  readonly key: string;
  readonly basis: ViewBasis;
  readonly box: DrawingBox;
  readonly columns: number;
  readonly rows: number;
  /** The very fine meshes are asked for first. */
  readonly fine: boolean;
  readonly parts: readonly ShadePart[];
}

/** `refused`: nothing is calculated for this view, and why. */
export type ShadePlanned = ShadePlan | { readonly refused: "tooMany" | "failed" };

/** The colour of each body and of its faces that have one of their own, from the appearance or the material. */
function colorsOf(doc: HalfCubeDocument): (body: BodyView) => Pick<ShadePart, "color" | "faceColors"> {
  const byId = new Map(allBodies(doc).map((b) => [b.id, b]));
  const known = new Map<string, Pick<ShadePart, "color" | "faceColors">>();
  return (view) => {
    let found = known.get(view.id);
    if (!found) {
      const effective = effectiveAppearance(doc, byId.get(view.id) ?? {});
      const color = effective.body?.color ?? PLAIN_LOOK.color;
      const faces = [...faceLooksByIndex(effective, view.faces.map((f) => f.name)).byIndex].filter(([, look]) => look.color !== color).sort(([a], [b]) => a - b);
      found = { color, ...(faces.length ? { faceColors: new Map(faces.map(([face, look]) => [face, look.color])) } : {}) };
      known.set(view.id, found);
    }
    return found;
  };
}

/** The plans of the filled views of one sheet, by the ids of the views: they share the points a sheet may have. */
export function planShades(doc: HalfCubeDocument, bodies: readonly BodyView[], views: ReadonlyMap<string, ShadeViewInput>): Map<string, ShadePlanned> {
  const byId = new Map(bodies.map((b) => [b.id, b]));
  const colors = colorsOf(doc);
  const sizes = shadeSizes([...views.values()].map(({ box, factor }) => ({ width: (box.maxU - box.minU) * factor, height: (box.maxV - box.minV) * factor })));
  const out = new Map<string, ShadePlanned>();
  let at = 0;
  for (const [id, { basis, box, factor, entries, skip }] of views) {
    const { columns, rows } = sizes[at++]!;
    const width = box.maxU - box.minU, height = box.maxV - box.minV;
    if (!(width > 0 && height > 0 && factor > 0 && Number.isFinite(width * factor) && Number.isFinite(height * factor))) {
      out.set(id, { refused: "failed" });
      continue;
    }
    const parts = entries.flatMap((entry, i): ShadePart[] => {
      const body = skip?.has(i) ? undefined : byId.get(entry.body);
      // A mesh body has no lines in a drawing, so it gets no filling either.
      if (!body || body.kind === "mesh") return [];
      return [{ body, ...(entry.place ? { place: entry.place } : {}), ...colors(body) }];
    });
    const fine = factor > SHADE_DISPLAY_MESH_UP_TO;
    if (!fine && parts.reduce((sum, p) => sum + p.body.mesh.indices.length / 3, 0) > SHADE_LIMITS.triangles) {
      out.set(id, { refused: "tooMany" });
      continue;
    }
    const key = JSON.stringify([
      basis.right, basis.up, basis.towards, [box.minU, box.maxU, box.minV, box.maxV], columns, rows, fine,
      // The display mesh of a body changes with the display accuracy while its mesh key stays.
      parts.map((p) => [p.body.meshKey, fine ? 0 : p.body.mesh.indices.length, p.place ?? 0, p.color, p.faceColors ? [...p.faceColors] : 0]),
    ]);
    out.set(id, { key, basis, box, columns, rows, fine, parts });
  }
  return out;
}

/** The display mesh about the middle of its body, in arrays of its own. */
function displayMesh({ bbox: { min, max }, mesh }: BodyView): ShadeMesh {
  const middle = [(min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2] as const;
  // A plain loop: this runs in the window, and with a function for each value millions of corners would hold it up.
  const positions = new Float32Array(mesh.positions.length);
  for (let i = 0; i < positions.length; i++) positions[i] = mesh.positions[i]! - middle[i % 3]!;
  return {
    origin: { x: middle[0], y: middle[1], z: middle[2] },
    positions,
    normals: mesh.normals.slice(),
    indices: mesh.indices.slice(),
    triangleFace: mesh.triangleFace.slice(),
  };
}

const fineShadeMesh = ({ origin, positions, normals, indices, triangleFace }: FineMesh): ShadeMesh => ({
  origin: { x: origin[0], y: origin[1], z: origin[2] },
  positions: Float32Array.from(positions),
  normals: Float32Array.from(normals),
  indices: Uint32Array.from(indices),
  triangleFace: Uint32Array.from(triangleFace),
});

/**
 * The request of a plan. `fine`: the very fine meshes by mesh key, for a plan that asks for them; a body without one has no triangles. Every body is one mesh,
 * however often it is there, and every array is a new one, which may be handed over to a worker.
 */
export function shadeRequest(plan: ShadePlan, fine: ReadonlyMap<string, FineMesh> = new Map()): ShadeRequest {
  const meshes = new Map<string, ShadeMesh | null>();
  const bodies = plan.parts.flatMap(({ body, place, color, faceColors }): ShadeBody[] => {
    let mesh = meshes.get(body.id);
    if (mesh === undefined) {
      const own = plan.fine ? fine.get(body.meshKey) : undefined;
      meshes.set(body.id, (mesh = plan.fine ? (own ? fineShadeMesh(own) : null) : displayMesh(body)));
    }
    return mesh ? [{ mesh, color, ...(place ? { place } : {}), ...(faceColors ? { faceColors } : {}) }] : [];
  });
  const { key, basis, box, columns, rows } = plan;
  return { key, basis, box: { minU: box.minU, maxU: box.maxU, minV: box.minV, maxV: box.maxV }, columns, rows, bodies };
}
