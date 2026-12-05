// From the document's analysis entries, the model the engine built and the answers of the analysis requests to what the 3D view draws and
// what the window says about each entry. Pure functions (no React, no engine): the hook use-analyses.ts only asks the engine for what
// planRequests lists, keeps the answers in a cache and calls buildAnalysisContent again.
//
// What is asked: for every entry whose eye is on, the analysis mesh of each body it covers (zebra and curvature map, one request per body,
// shared by entries that ask the same thing) or the comb samples of its edges (a comb on sketch curves needs no engine: curvature-comb.ts).
// An answer counts only for the body as it is now: it names the mesh key of the body it was computed on, and an answer for another key is
// ignored (the model changed meanwhile and the next plan asks again).
import type { CombAnalysis, SurfaceAnalysis, SurfaceRequest } from "../../model/analysis-service.ts";
import { isNamedBy, type BodyView, type ModelView } from "../../model/index.ts";
import { sampleSketchComb } from "../../model/curvature-comb.ts";
import { analysesOf, resolveCombTarget, resolveSurfaceTarget, sketchStepOf } from "../../document/index.ts";
import type { Analysis, CurvatureMapAnalysis, HalfCubeDocument, ZebraAnalysis } from "../../document/types.ts";
import { autoRange, curvatureValue, effectiveRange, isSequential, type ValueRange } from "../../viewport/analysis-math.ts";
import { DEFAULT_MANUAL_BOUND } from "../../document/index.ts";
import { isOriginPlane } from "../../document/sketch-plane.ts";
import { combSegments, planarRuns, type CombRun } from "../../viewport/comb-geometry.ts";
import { originPlaneFrame } from "../../viewport/geometry.ts";
import { sketchPlaneState } from "../../model/sketch-frames.ts";
import { unbuiltBodies, type Unbuilt } from "./analysis-unbuilt.ts";
import { viewFrameOf } from "./view-bridge.ts";
import type { AnalysisComb, AnalysisContent, AnalysisSurface } from "../../viewport/types.ts";

/** An answer in the cache: being asked, there, or failed with the engine's error code and text. */
export type Cached<T> = { state: "loading" } | { state: "ready"; value: T } | { state: "failed"; code: string; message: string };

export interface AnalysisCache {
  surface(key: string): Cached<SurfaceAnalysis> | undefined;
  comb(key: string): Cached<CombAnalysis> | undefined;
}

/** The answers of the engine, by request key. A mutable store that the hook keeps in one place; the pure functions below only read it. */
export class AnalysisStore implements AnalysisCache {
  private readonly surfaces = new Map<string, Cached<SurfaceAnalysis>>();
  private readonly combs = new Map<string, Cached<CombAnalysis>>();

  surface(key: string): Cached<SurfaceAnalysis> | undefined {
    return this.surfaces.get(key);
  }

  comb(key: string): Cached<CombAnalysis> | undefined {
    return this.combs.get(key);
  }

  setSurface(key: string, value: Cached<SurfaceAnalysis>): void {
    this.surfaces.set(key, value);
  }

  setComb(key: string, value: Cached<CombAnalysis>): void {
    this.combs.set(key, value);
  }

  /** Forgets every failed answer, so the next plan asks for it again. */
  forgetFailures(): void {
    for (const [k, v] of this.surfaces) if (v.state === "failed") this.surfaces.delete(k);
    for (const [k, v] of this.combs) if (v.state === "failed") this.combs.delete(k);
  }

  /** Lets go of every answer that nothing asks for (an answer holds a mesh). */
  keepOnly(surfaces: ReadonlySet<string>, combs: ReadonlySet<string>): void {
    for (const k of [...this.surfaces.keys()]) if (!surfaces.has(k)) this.surfaces.delete(k);
    for (const k of [...this.combs.keys()]) if (!combs.has(k)) this.combs.delete(k);
  }
}

export interface SurfaceWant {
  key: string;
  request: SurfaceRequest;
}

export interface CombWant {
  key: string;
  edges: { body: string; edge: string }[];
  teeth: number;
}

export interface Plan {
  surfaces: SurfaceWant[];
  combs: CombWant[];
}

const committedBody = (view: ModelView, id: string): BodyView | undefined => view.bodies.find((b) => b.id === id && !b.preview);

export const surfaceKey = (body: string, meshKey: string, accuracy: string, faces: readonly string[] | null): string => `${body}|${meshKey}|${accuracy}|${faces ? faces.join(",") : "*"}`;

/** What is asked of one entry that colours: per covered body the faces (null = all) and the mesh key of the body now. */
function surfaceAsks(doc: HalfCubeDocument, view: ModelView, entry: ZebraAnalysis | CurvatureMapAnalysis): { body: BodyView; faces: readonly string[] | null; key: string }[] {
  const resolved = resolveSurfaceTarget(doc, entry.target, { visibleOnly: true });
  const out: { body: BodyView; faces: readonly string[] | null; key: string }[] = [];
  for (const id of resolved.bodies) {
    const body = committedBody(view, id);
    if (!body) continue;
    const faces = resolved.faces ? (resolved.faces.get(id) ?? null) : null;
    out.push({ body, faces, key: surfaceKey(id, body.meshKey, entry.accuracy, faces) });
  }
  return out;
}

function combAsk(doc: HalfCubeDocument, view: ModelView, entry: Extract<Analysis, { kind: "curvatureComb" }>): CombWant | null {
  const resolved = resolveCombTarget(doc, entry.target);
  if (resolved.kind !== "edges") return null;
  const edges = resolved.edges.filter((e) => committedBody(view, e.body));
  if (edges.length === 0) return null;
  const keys = [...new Set(edges.map((e) => e.body))].map((id) => `${id}@${committedBody(view, id)!.meshKey}`);
  return { key: `${edges.map((e) => `${e.body}:${e.edge}`).join(",")}|${entry.teeth}|${keys.join(",")}`, edges, teeth: entry.teeth };
}

/** The requests the entries with an eye on need, without duplicates. */
export function planRequests(doc: HalfCubeDocument, view: ModelView): Plan {
  const surfaces = new Map<string, SurfaceWant>();
  const combs = new Map<string, CombWant>();
  for (const entry of analysesOf(doc)) {
    if (!entry.visible) continue;
    if (entry.kind === "curvatureComb") {
      const want = combAsk(doc, view, entry);
      if (want) combs.set(want.key, want);
      continue;
    }
    for (const ask of surfaceAsks(doc, view, entry)) surfaces.set(ask.key, { key: ask.key, request: { body: ask.body.id, faces: ask.faces, accuracy: entry.accuracy } });
  }
  return { surfaces: [...surfaces.values()], combs: [...combs.values()] };
}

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

/**
 * Remembers what was made for an entry while nothing it depends on has changed. The document hands out the same entry object until it is
 * edited and the engine's answer is the same object until it is asked for again, so a commit that touches something else (a sketch edit, a
 * rename of another entry) makes the same surfaces and lines again, and the 3D view has nothing to upload. A fresh memo remembers nothing.
 */
export class BuildMemo {
  private readonly made = new Map<string, { deps: readonly unknown[]; value: unknown }>();

  /** The value made for `key` last time when every dependency is the same object (or equal primitive), otherwise made again by `make`. */
  get<T>(key: string, deps: readonly unknown[], make: () => T): T {
    const known = this.made.get(key);
    if (known && known.deps.length === deps.length && known.deps.every((d, i) => Object.is(d, deps[i]))) return known.value as T;
    const value = make();
    this.made.set(key, { deps, value });
    return value;
  }

  /** What was made for `key` last time, whatever it depended on (undefined when nothing was). */
  peek<T>(key: string): T | undefined {
    return this.made.get(key)?.value as T | undefined;
  }

  /** Forgets the entries that are not in `keys` any more. */
  keepOnly(keys: ReadonlySet<string>): void {
    for (const k of [...this.made.keys()]) if (!keys.has(k)) this.made.delete(k);
  }
}

/** True when two contents hold the very same surfaces and lines (nothing to upload again). */
export function sameContent(a: AnalysisContent | null, b: AnalysisContent): boolean {
  if (!a || a.surfaces.length !== b.surfaces.length || a.combs.length !== b.combs.length) return false;
  return a.surfaces.every((s, i) => s === b.surfaces[i]) && a.combs.every((c, i) => c === b.combs[i]);
}

/** What is made of the answers for one entry: its surfaces, the colour bar range of a curvature map and the bodies (and versions) it was made for. */
interface MadeSurfaces {
  surfaces: AnalysisSurface[];
  range: ValueRange | null;
  meshes: string;
}

/** What the window says about one entry. */
export interface EntryStatus {
  /** ready: it is drawn; loading: the engine is asked; failed: the engine refused (code and text); hidden: the eye is off; empty: nothing to draw yet. */
  state: "ready" | "loading" | "failed" | "hidden" | "empty";
  code?: string;
  message?: string;
  /** Faces or edges the engine does not have any more (they are shown as missing). */
  missing: number;
  /**
   * Bodies of the target that are not built (their step is suppressed, behind the rollback marker or failed), so the entry has nothing to
   * draw for them: every body of the target (state "empty") or only some of them. Absent when all are built or nothing says otherwise.
   */
  unbuilt?: Unbuilt;
}

export interface BuiltAnalysis {
  content: AnalysisContent;
  statuses: Map<string, EntryStatus>;
  /** The colour bar range of every visible curvature map (what its surfaces are drawn with). */
  ranges: Map<string, ValueRange>;
}

export interface BuildOptions {
  /** The display style shades faces: the surfaces are then drawn; without faces (wireframe) they are left out, the combs stay. */
  shaded: boolean;
}

/** The faces of the body the stored names stand for: a name is a face's own name or its shorter reference name (the engine resolves it the same way). */
function faceIdsOf(body: BodyView, names: readonly string[]): number[] {
  const ids: number[] = [];
  body.faces.forEach((f, i) => {
    if (names.some((n) => isNamedBy(f, n))) ids.push(i);
  });
  return ids;
}

export function buildAnalysisContent(doc: HalfCubeDocument, view: ModelView, cache: AnalysisCache, options: BuildOptions, memo: BuildMemo = new BuildMemo()): BuiltAnalysis {
  const kept = new Set<string>();
  const surfaces: AnalysisSurface[] = [];
  const combs: AnalysisComb[] = [];
  const statuses = new Map<string, EntryStatus>();
  const ranges = new Map<string, ValueRange>();

  for (const entry of analysesOf(doc)) {
    if (!entry.visible) {
      statuses.set(entry.id, { state: "hidden", missing: 0 });
      continue;
    }
    if (entry.kind === "curvatureComb") {
      statuses.set(entry.id, buildComb(doc, view, cache, entry, combs, memo, kept));
      continue;
    }
    const asks = surfaceAsks(doc, view, entry);
    let state: EntryStatus["state"] = asks.length === 0 ? "empty" : "ready";
    let failure: { code: string; message: string } | null = null;
    let missing = 0;
    const ready: { ask: (typeof asks)[number]; answer: SurfaceAnalysis }[] = [];
    for (const ask of asks) {
      const got = cache.surface(ask.key);
      if (!got || got.state === "loading") state = state === "ready" ? "loading" : state;
      else if (got.state === "failed") {
        state = "failed";
        failure ??= got;
      } else if (got.value.meshKey === ask.body.meshKey) {
        ready.push({ ask, answer: got.value });
        missing += got.value.missingFaces.length;
      } else state = "loading";
    }
    // What is made of the answers depends on the entry, the answers themselves and the faces of the bodies they cover: nothing else.
    const deps = [entry, ...ready.map((r) => r.answer), ...ready.map((r) => r.ask.body.faces.map((f) => f.name).join("|"))];
    kept.add(`s:${entry.id}`);
    // While a new answer is on its way (another target, another accuracy) the entry keeps showing what it showed, as long as the bodies
    // are the same ones; otherwise the surface would vanish for a moment and the plain body would show through. A failed request shows nothing.
    const meshes = asks.map((a) => `${a.body.id}@${a.body.meshKey}`).join(",");
    const previous = memo.peek<MadeSurfaces>(`s:${entry.id}`);
    const keep = state === "loading" && previous !== undefined && previous.meshes === meshes;
    const made: MadeSurfaces = keep ? previous : memo.get(`s:${entry.id}`, deps, () => {
      const out: AnalysisSurface[] = [];
      let range: ValueRange | null = null;
      // The colour bar of a curvature map is common to all its bodies: the values of all of them decide the automatic range.
      let valuesOf: ((r: SurfaceAnalysis) => Float32Array) | null = null;
      if (entry.kind === "curvatureMap") {
        const map = entry;
        valuesOf = (r) => {
          const values = new Float32Array(r.k1.length);
          for (let i = 0; i < values.length; i++) values[i] = curvatureValue(map.curvature, r.k1[i]!, r.k2[i]!);
          return values;
        };
        const sequential = isSequential(map.curvature);
        if (map.range.mode === "manual") range = effectiveRange(map.curvature, map.range.min, map.range.max);
        else {
          const all = ready.map((r) => valuesOf!(r.answer));
          const values = new Float32Array(all.reduce((n, v) => n + v.length, 0));
          const weights = new Float32Array(values.length);
          let at = 0;
          ready.forEach((r, i) => {
            values.set(all[i]!, at);
            weights.set(vertexWeights(r.answer.positions, r.answer.indices), at);
            at += all[i]!.length;
          });
          range = autoRange(values, weights, sequential, DEFAULT_MANUAL_BOUND[map.curvature]);
        }
      }
      for (const { ask, answer } of ready) {
        const replaces = ask.faces ? faceIdsOf(ask.body, ask.faces) : null;
        const common = { key: `${entry.id}:${ask.body.id}`, bodyId: ask.body.id, replacesFaces: replaces, positions: answer.positions, normals: answer.normals, indices: answer.indices, showEdges: entry.showEdges };
        if (entry.kind === "zebra") out.push({ ...common, look: { kind: "zebra", direction: entry.direction, spacingDeg: entry.spacing, fixedTo: entry.fixedTo } });
        else out.push({ ...common, look: { kind: "curvature", values: valuesOf!(answer), range: range!, sequential: isSequential(entry.curvature) } });
      }
      return { surfaces: out, range, meshes };
    });
    surfaces.push(...made.surfaces);
    if (made.range && made.surfaces.length > 0) ranges.set(entry.id, made.range);
    const unbuilt = unbuiltBodies(doc, view, resolveSurfaceTarget(doc, entry.target, { visibleOnly: true }).bodies);
    statuses.set(entry.id, { state: failure ? "failed" : state, ...(failure ?? {}), missing, ...(unbuilt ? { unbuilt } : {}) });
  }
  memo.keepOnly(kept);
  return { content: { surfaces: options.shaded ? surfaces : [], combs }, statuses, ranges };
}

function buildComb(doc: HalfCubeDocument, view: ModelView, cache: AnalysisCache, entry: Extract<Analysis, { kind: "curvatureComb" }>, out: AnalysisComb[], memo: BuildMemo, kept: Set<string>): EntryStatus {
  const resolved = resolveCombTarget(doc, entry.target);
  if (resolved.kind === "sketch") {
    const step = sketchStepOf(doc, resolved.sketch);
    if (!step) return { state: "empty", missing: 0 };
    // A comb on a sketch belongs to it: it is shown while the sketch is (the eye of the sketch hides it too).
    if (!step.visible) return { state: "ready", missing: 0 };
    // A sketch on a body face lies where the shown model put its face; without a frame (face lost, not rebuilt yet) it has no comb.
    const planeState = sketchPlaneState(step, view.steps);
    if (planeState.state !== "resolved") return { state: "empty", missing: 0 };
    const frame = isOriginPlane(step.plane) ? originPlaneFrame(step.plane.plane) : viewFrameOf(planeState.frame);
    // The lines depend on the entry, the sketch step and where its plane lies only: an edit of anything else leaves them as they are.
    kept.add(`c:${entry.id}`);
    const made = memo.get(`c:${entry.id}`, [entry, step, JSON.stringify(frame)], () => {
      const sampling = sampleSketchComb(step.sketch, resolved.curves, entry.teeth);
      const runs = planarRuns(sampling.curves, frame);
      const seg = combSegments(runs, entry.lengthScale, entry.side, entry.envelope);
      return { comb: { key: entry.id, teeth: seg.teeth, envelope: seg.envelope } satisfies AnalysisComb, empty: runs.length === 0, missing: sampling.missing.length };
    });
    out.push(made.comb);
    return { state: made.empty ? "empty" : "ready", missing: made.missing + resolved.gaps.length };
  }
  // Edges of a body that is not built have no curve to put the comb on; the entry says so.
  const unbuilt = unbuiltBodies(doc, view, resolved.edges.map((e) => e.body));
  const note = unbuilt ? { unbuilt } : {};
  const want = combAsk(doc, view, entry);
  if (!want) return { state: "empty", missing: 0, ...note };
  const got = cache.comb(want.key);
  if (!got || got.state === "loading") return { state: "loading", missing: 0, ...note };
  if (got.state === "failed") return { state: "failed", code: got.code, message: got.message, missing: 0, ...note };
  const answer = got.value;
  // Curves computed on another version of their body are out of date; the next plan asks again.
  const current = answer.curves.filter((c) => committedBody(view, c.body)?.meshKey === c.meshKey);
  if (current.length !== answer.curves.length) return { state: "loading", missing: answer.missing.length, ...note };
  kept.add(`c:${entry.id}`);
  const comb = memo.get(`c:${entry.id}`, [entry, answer], () => {
    const runs: CombRun[] = answer.curves.map((c) => ({ points: answer.points, directions: answer.directions, curvature: answer.curvature, start: c.sampleStart, count: c.sampleCount }));
    const seg = combSegments(runs, entry.lengthScale, entry.side, entry.envelope);
    return { key: entry.id, teeth: seg.teeth, envelope: seg.envelope } satisfies AnalysisComb;
  });
  out.push(comb);
  return { state: "ready", missing: answer.missing.length, ...note };
}
