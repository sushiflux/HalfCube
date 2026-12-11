// What the kinds that colour faces have in common: which analysis meshes an entry needs (one request per covered body, shared by entries that ask the
// same thing), which answers still belong to the body as it is now, and the surfaces made of them. A kind only says how the points are coloured
// (the `paint` of buildSurfaces). Pure functions, no React.
import { resolveSurfaceTarget } from "../../document/index.ts";
import type { HalfCubeDocument, SurfaceTarget } from "../../document/types.ts";
import type { SurfaceAnalysis, SurfaceRequest } from "../../model/analysis-service.ts";
import type { BodyView, ModelView } from "../../model/index.ts";
import { isNamedBy } from "../../model/reference-names.ts";
import { unbuiltBodies } from "../../screens/main/analysis-unbuilt.ts";
import { bodyNameOf } from "../../screens/main/view-bridge.ts";
import type { ValueRange } from "../../viewport/analysis-math.ts";
import type { AnalysisLook, AnalysisSurface } from "../../viewport/types.ts";
import type { AnalysisWant, BuildContext, EntryContent, EntryStatus, PlanContext } from "../content.ts";

/** The part of an entry the coloured surfaces depend on; every kind that colours faces of bodies by their analysis mesh has it. */
export interface SurfaceEntry {
  readonly id: string;
  readonly target: SurfaceTarget;
  readonly accuracy: "fine" | "veryFine";
  readonly showEdges: boolean;
}

/** The channel of the analysis meshes. */
export const SURFACE_CHANNEL = "surface";

export interface SurfaceWant extends AnalysisWant<SurfaceAnalysis> {
  readonly request: SurfaceRequest;
}

/** One body an entry covers: the body as the model has it now and the faces that are asked for (null: all). */
export interface SurfaceAsk {
  readonly body: BodyView;
  readonly faces: readonly string[] | null;
  readonly want: SurfaceWant;
}

/** A body of the model by its id; the preview of a dialog is no body of the document. */
export const committedBody = (view: ModelView, id: string): BodyView | undefined => view.bodies.find((b) => b.id === id && !b.preview);

/** The name of a body for a list; its id when the document does not have it (any more). */
export const bodyName = ({ doc }: Pick<PlanContext, "doc">, id: string): string => bodyNameOf(doc, id) || id;

export const surfaceKey = (body: string, meshKey: string, accuracy: string, faces: readonly string[] | null): string => `${body}|${meshKey}|${accuracy}|${faces ? faces.join(",") : "*"}`;

/** The request for the analysis mesh of one body. */
function surfaceWant(body: BodyView, faces: readonly string[] | null, accuracy: SurfaceEntry["accuracy"]): SurfaceWant {
  const request: SurfaceRequest = { body: body.id, faces, accuracy };
  return { channel: SURFACE_CHANNEL, key: surfaceKey(body.id, body.meshKey, accuracy, faces), request, ask: (service) => service.surface(request) };
}

/**
 * What an entry needs to know of its target: per covered body that is shown the faces (null = all) and the request. A body made of the triangles of a mesh
 * file has no surfaces whose normals and curvatures the engine could give, so it is left out.
 */
export function surfaceAsks({ doc, view }: PlanContext, entry: SurfaceEntry): SurfaceAsk[] {
  const resolved = resolveSurfaceTarget(doc, entry.target, { visibleOnly: true });
  const out: SurfaceAsk[] = [];
  for (const id of resolved.bodies) {
    const body = committedBody(view, id);
    if (!body || body.kind === "mesh") continue;
    const faces = resolved.faces ? (resolved.faces.get(id) ?? null) : null;
    out.push({ body, faces, want: surfaceWant(body, faces, entry.accuracy) });
  }
  return out;
}

/** The requests for the analysis meshes of an entry. */
export const surfaceWants = (ctx: PlanContext, entry: SurfaceEntry): SurfaceWant[] => surfaceAsks(ctx, entry).map((a) => a.want);

/** The area that belongs to each vertex: a third of every triangle it is a corner of (the weight of its value in the automatic range). */
export function vertexWeights(positions: ArrayLike<number>, indices: ArrayLike<number>): Float32Array {
  const w = new Float32Array(positions.length / 3);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3;
    const ux = positions[b]! - positions[a]!, uy = positions[b + 1]! - positions[a + 1]!, uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!, vy = positions[c + 1]! - positions[a + 1]!, vz = positions[c + 2]! - positions[a + 2]!;
    const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 3;
    w[indices[t]!]! += area;
    w[indices[t + 1]!]! += area;
    w[indices[t + 2]!]! += area;
  }
  return w;
}

/** The faces of the body the stored names stand for: a name is a face's own name or its shorter reference name (the engine resolves it the same way). */
export function faceIdsOf(body: BodyView, names: readonly string[]): number[] {
  const ids: number[] = [];
  body.faces.forEach((f, i) => {
    if (names.some((n) => isNamedBy(f, n))) ids.push(i);
  });
  return ids;
}

/** The note "not built" of a status for the bodies a target names, ready to be spread into it; empty when every body is built. */
export function unbuiltNote(doc: HalfCubeDocument, view: ModelView, bodies: readonly string[]): Pick<EntryStatus, "unbuilt"> {
  const unbuilt = unbuiltBodies(doc, view, bodies);
  return unbuilt ? { unbuilt } : {};
}

/** The answers for one body: its analysis mesh and, for a kind that asks for more, the second answer. */
export interface SurfacePart<X> {
  readonly ask: SurfaceAsk;
  readonly answer: SurfaceAnalysis;
  readonly extra: X;
}

/** What a kind makes of the answers of all bodies together: one look per part, in the order of the parts. */
export interface Painted {
  readonly looks: readonly AnalysisLook[];
  /** The two ends of the colour bar common to every body of the entry; null or absent for a kind without one. */
  readonly range?: ValueRange | null;
  /** What the properties of the kind show beside the settings (EntryStatus.facts). */
  readonly facts?: unknown;
}

export interface SurfacePainter<X> {
  /** How the points are coloured, for at least one body. Called again only when the entry, an answer, the faces of a body or a value of `deps` changed. */
  paint(parts: readonly SurfacePart<X>[]): Painted;
  /** A second request per body, computed on the same version of it (its answer names the mesh key too). The kind lists it in its plan as well. */
  extra?(ask: SurfaceAsk): AnalysisWant<X & { meshKey: string }>;
  /** What the colours depend on beside the entry and the answers (a direction read from the model), as primitives or objects that stay the same. */
  deps?: readonly unknown[];
}

/** What is made of the answers for one entry, with the bodies (and versions) it was made for. */
interface MadeSurfaces {
  surfaces: AnalysisSurface[];
  range: ValueRange | null;
  facts: unknown;
  meshes: string;
}

/** The coloured surfaces of an entry from the answers that are there, and what the window says about it. */
export function buildSurfaces<X = undefined>(ctx: BuildContext, entry: SurfaceEntry, painter: SurfacePainter<X>): EntryContent {
  const asks = surfaceAsks(ctx, entry);
  let state: EntryStatus["state"] = asks.length === 0 ? "empty" : "ready";
  let failure: { code: string; message: string } | null = null;
  let missing = 0;
  const parts: SurfacePart<X>[] = [];
  for (const ask of asks) {
    const surface = ctx.answer(ask.want);
    const extraWant = painter.extra?.(ask);
    const extra = extraWant ? ctx.answer(extraWant) : undefined;
    const answers = extraWant ? [surface, extra] : [surface];
    const refused = answers.find((a) => a?.state === "failed");
    if (refused?.state === "failed") {
      state = "failed";
      failure ??= { code: refused.code, message: refused.message };
      continue;
    }
    // An answer counts only for the body as it is now; one for another version is out of date and the next plan asks again.
    const current = answers.every((a) => a?.state === "ready" && a.value.meshKey === ask.body.meshKey);
    if (!current || surface?.state !== "ready") {
      if (state === "ready") state = "loading";
      continue;
    }
    parts.push({ ask, answer: surface.value, extra: (extra?.state === "ready" ? extra.value : undefined) as X });
    missing += surface.value.missingFaces.length;
  }
  // What is made of the answers depends on the entry, the answers themselves and the faces of the bodies they cover: nothing else.
  const deps = [entry, ...parts.map((p) => p.answer), ...parts.map((p) => p.extra), ...parts.map((p) => p.ask.body.faces.map((f) => f.name).join("|")), ...(painter.deps ?? [])];
  // While a new answer is on its way (another target, another accuracy) the entry keeps showing what it showed, as long as the bodies
  // are the same ones; otherwise the surface would vanish for a moment and the plain body would show through. A failed request shows nothing.
  const meshes = asks.map((a) => `${a.body.id}@${a.body.meshKey}`).join(",");
  const previous = ctx.previous<MadeSurfaces>("surfaces");
  const made: MadeSurfaces =
    state === "loading" && previous !== undefined && previous.meshes === meshes
      ? previous
      : ctx.memo("surfaces", deps, () => {
          const painted: Painted = parts.length > 0 ? painter.paint(parts) : { looks: [] };
          const surfaces = parts.map(({ ask, answer }, i): AnalysisSurface => ({
            key: `${entry.id}:${ask.body.id}`,
            bodyId: ask.body.id,
            replacesFaces: ask.faces ? faceIdsOf(ask.body, ask.faces) : null,
            positions: answer.positions,
            normals: answer.normals,
            indices: answer.indices,
            showEdges: entry.showEdges,
            look: painted.looks[i]!,
          }));
          return { surfaces, range: painted.range ?? null, facts: painted.facts, meshes };
        });
  const covered = resolveSurfaceTarget(ctx.doc, entry.target, { visibleOnly: true }).bodies;
  return {
    surfaces: made.surfaces,
    range: made.surfaces.length > 0 ? made.range : null,
    status: {
      state,
      ...(failure ?? {}),
      missing,
      ...(made.facts === undefined ? {} : { facts: made.facts }),
      ...unbuiltNote(ctx.doc, ctx.view, covered),
    },
  };
}
