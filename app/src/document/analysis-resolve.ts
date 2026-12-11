// The targets of the analysis entries resolved against the document: the bodies a surface target covers, the edges or sketch curves a comb sits on,
// and the references that lead nowhere (gaps). Pure functions of the document that know nothing of the kinds of entries, so the rules of the
// kinds (analyses/<kind>/rules.ts) can use them. What the kinds make of them (who displaces whom, the cleanup) is in analysis-targets.ts, which also
// says how dangling references are treated.
import { curveElements } from "./sketch-elements.ts";
import type { BodiesTarget, BodyEdgeRef, CombTarget, HalfCubeDocument, SketchData, SketchFeature, SurfaceTarget } from "./types.ts";

/** A reference of an entry that leads nowhere. component, body and sketch are structural; curve (a curve id the sketch does not have) is soft. */
export type TargetGap =
  | { kind: "component"; id: string }
  | { kind: "body"; id: string }
  | { kind: "sketch"; id: string }
  | { kind: "curve"; sketch: string; id: string };

/** True for a gap that can never close again (a deleted document entity); the cleanup removes those. */
export const isStructuralGap = (gap: TargetGap): boolean => gap.kind !== "curve";

export const isSurfaceTarget = (target: SurfaceTarget | CombTarget | BodiesTarget): target is SurfaceTarget =>
  target.kind === "component" || target.kind === "allBodies" || target.kind === "faces";

/** The sketch step with this id (the timeline step, not a step inside a sketch), or undefined. */
export function sketchStepOf(doc: HalfCubeDocument, id: string): SketchFeature | undefined {
  const f = doc.timeline.find((step) => step.id === id);
  return f && f.type === "sketch" ? f : undefined;
}

/** The ids of every body the document lists. */
export const bodyIdsOfDocument = (doc: HalfCubeDocument): Set<string> => new Set(doc.components.flatMap((c) => c.bodies.map((b) => b.id)));
const hiddenBodyIds = (doc: HalfCubeDocument): Set<string> => new Set(doc.components.flatMap((c) => c.bodies.filter((b) => !b.visible).map((b) => b.id)));

/** Adds a gap once. */
export function pushGap(gaps: TargetGap[], gap: TargetGap): void {
  const same = gaps.some((g) => g.kind === gap.kind && g.id === gap.id && (g.kind !== "curve" || (gap.kind === "curve" && g.sketch === gap.sketch)));
  if (!same) gaps.push(gap);
}

export interface ResolveOptions {
  /** Leave out bodies that are hidden (what the viewport draws). Default false: the entry's target, whatever its eyes say. */
  visibleOnly?: boolean;
}

export interface ResolvedSurfaceTarget {
  /** Ids of the bodies the target covers, without duplicates, in document order (faces: in the order the faces name them). */
  bodies: string[];
  /** Per body the persistent face names the target limits it to; null when the whole of every body is covered. */
  faces: ReadonlyMap<string, readonly string[]> | null;
  /** References that lead nowhere (a deleted component or body). */
  gaps: TargetGap[];
}

/**
 * The bodies a zebra or curvature map covers. component: every body of that component (the components have no occurrences yet;
 * when they do, all of them belong here: the entry keeps its component when another one is activated). allBodies: every
 * visible body. faces: the bodies of the named faces, limited to those faces. The persistent face names are not checked here;
 * only the engine knows its faces.
 */
export function resolveSurfaceTarget(doc: HalfCubeDocument, target: SurfaceTarget, options: ResolveOptions = {}): ResolvedSurfaceTarget {
  const gaps: TargetGap[] = [];
  const hidden = options.visibleOnly ? hiddenBodyIds(doc) : new Set<string>();
  const keep = (ids: Iterable<string>): string[] => [...new Set(ids)].filter((id) => !hidden.has(id));
  switch (target.kind) {
    case "component": {
      const component = doc.components.find((c) => c.id === target.component);
      if (!component) {
        gaps.push({ kind: "component", id: target.component });
        return { bodies: [], faces: null, gaps };
      }
      return { bodies: keep(component.bodies.map((b) => b.id)), faces: null, gaps };
    }
    case "allBodies":
      return { bodies: keep(doc.components.flatMap((c) => c.bodies.filter((b) => b.visible).map((b) => b.id))), faces: null, gaps };
    case "faces": {
      const known = bodyIdsOfDocument(doc);
      const faces = new Map<string, string[]>();
      for (const ref of target.faces) {
        if (!known.has(ref.body)) {
          pushGap(gaps, { kind: "body", id: ref.body });
          continue;
        }
        if (hidden.has(ref.body)) continue;
        const names = faces.get(ref.body) ?? [];
        if (!names.includes(ref.face)) names.push(ref.face);
        faces.set(ref.body, names);
      }
      return { bodies: [...faces.keys()], faces, gaps };
    }
  }
}

export interface ResolvedBodiesTarget {
  /** Ids of the bodies the target covers, without duplicates, in document order (a list of bodies: in its own order). */
  bodies: string[];
  /** References that lead nowhere (a deleted component or body). */
  gaps: TargetGap[];
}

/** The bodies an entry about whole bodies covers: every body of a component, every visible body, or the listed ones. */
export function resolveBodiesTarget(doc: HalfCubeDocument, target: BodiesTarget, options: ResolveOptions = {}): ResolvedBodiesTarget {
  if (target.kind !== "bodies") {
    const { bodies, gaps } = resolveSurfaceTarget(doc, target, options);
    return { bodies, gaps };
  }
  const gaps: TargetGap[] = [];
  const known = bodyIdsOfDocument(doc);
  const hidden = options.visibleOnly ? hiddenBodyIds(doc) : new Set<string>();
  const listed = [...new Set(target.bodies)];
  for (const id of listed) if (!known.has(id)) pushGap(gaps, { kind: "body", id });
  return { bodies: listed.filter((id) => known.has(id) && !hidden.has(id)), gaps };
}

/** The ids of the bodies made of the triangles of a mesh file: they have no exact faces, so what colours exact faces leaves them alone. */
export function meshBodyIds(doc: HalfCubeDocument): Set<string> {
  return new Set(doc.timeline.flatMap((f) => (f.type === "meshImport" ? [f.body] : [])));
}

/** The kinds of curve a comb can sit on: every curve of a sketch but a text (its outlines are letters, not a curve to read the bend of). */
export type SketchCurveType = "line" | "circle" | "arc" | "ellipse" | "ellipseArc" | "spline" | "conic";

/** One curve of a sketch as a comb needs it named: its id and what kind of curve it is. */
export interface SketchCurveRef {
  id: string;
  type: SketchCurveType;
}

/** The curve of a sketch element, or null for a text. */
function combRef(c: { id: string; kind: string }): SketchCurveRef | null {
  return c.kind === "text" ? null : { id: c.id, type: c.kind as SketchCurveType };
}

export type ResolvedCombTarget =
  | { kind: "edges"; edges: BodyEdgeRef[]; gaps: TargetGap[] }
  | { kind: "sketch"; sketch: string; curves: SketchCurveRef[]; gaps: TargetGap[] };

/** The curves of a sketch that are not construction curves (every kind but text): lines first, then circles, arcs and so on, each in list order. */
export function drawnCurvesOf(sketch: SketchData): SketchCurveRef[] {
  return curveElements(sketch).flatMap((c) => (c.construction ? [] : (combRef(c) ?? [])));
}

/**
 * What a comb sits on. edges: the named edges of bodies the document has (the edge names themselves are the engine's to check).
 * sketch: every curve of the sketch that is not a construction curve. sketchCurves: exactly the curves named, construction or not
 * (the user chose them); a curve id the sketch does not have is a soft gap.
 */
export function resolveCombTarget(doc: HalfCubeDocument, target: CombTarget): ResolvedCombTarget {
  const gaps: TargetGap[] = [];
  if (target.kind === "edges") {
    const known = bodyIdsOfDocument(doc);
    const edges: BodyEdgeRef[] = [];
    for (const ref of target.edges) {
      if (known.has(ref.body)) edges.push(ref);
      else pushGap(gaps, { kind: "body", id: ref.body });
    }
    return { kind: "edges", edges, gaps };
  }
  const step = sketchStepOf(doc, target.sketch);
  if (!step) {
    gaps.push({ kind: "sketch", id: target.sketch });
    return { kind: "sketch", sketch: target.sketch, curves: [], gaps };
  }
  if (target.kind === "sketch") return { kind: "sketch", sketch: target.sketch, curves: drawnCurvesOf(step.sketch), gaps };
  const curves: SketchCurveRef[] = [];
  const all = curveElements(step.sketch);
  for (const id of target.curves) {
    const found = all.find((c) => c.id === id);
    const ref = found ? combRef(found) : null;
    if (ref) {
      if (!curves.some((c) => c.id === id)) curves.push(ref);
    } else {
      pushGap(gaps, { kind: "curve", sketch: target.sketch, id });
    }
  }
  return { kind: "sketch", sketch: target.sketch, curves, gaps };
}
