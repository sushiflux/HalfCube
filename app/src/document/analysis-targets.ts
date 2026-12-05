// What an analysis entry points at, resolved against the document: the bodies a zebra or curvature map colours, the edges or sketch
// curves a comb sits on, the references that lead nowhere (gaps), the cleanup when something an entry points at is deleted, and
// the rule that per body only one colouring entry shows its colours at a time. Pure functions of the document, no store.
//
// How dangling references are treated (the same split the rest of the document makes):
//  - Things of the document itself (a component, a body, a sketch step) are structural. Their ids are never reused, so a
//    reference to a deleted one can never come back. A delete of such a thing must call pruneAnalyses in the same undo step; the
//    reference is dropped, and an entry that has no target left goes with it (a comb on a deleted sketch goes with the sketch, as
//    the schema says). The document check reports a structural gap as a problem, so a delete that forgot the cleanup is caught
//    at the store instead of leaving an entry that points at nothing.
//  - Things that exist only as engine geometry (the persistent name of a face or an edge) and the curve ids inside an existing
//    sketch are soft: they are kept, resolution lists the curve gaps, and the engine answer names the missing faces and edges
//    (missingFaces, missing). A face can come back (a parameter change, an undo), so it is never guessed and never pruned.
import { curveElements } from "./sketch-elements.ts";
import type { Analysis, BodyEdgeRef, CombTarget, CurvatureMapAnalysis, HalfCubeDocument, SketchData, SketchFeature, SurfaceTarget, ZebraAnalysis } from "./types.ts";

/** A reference of an entry that leads nowhere. component, body and sketch are structural; curve (a curve id the sketch does not have) is soft. */
export type TargetGap =
  | { kind: "component"; id: string }
  | { kind: "body"; id: string }
  | { kind: "sketch"; id: string }
  | { kind: "curve"; sketch: string; id: string };

/** True for a gap that can never close again (a deleted document entity); the cleanup removes those. */
export const isStructuralGap = (gap: TargetGap): boolean => gap.kind !== "curve";

/** The kinds of entries that colour faces. Of those only one entry per body shows at a time; a comb draws lines and is not one of them. */
export const isColouring = (analysis: Analysis): analysis is ZebraAnalysis | CurvatureMapAnalysis => analysis.kind === "zebra" || analysis.kind === "curvatureMap";

export const isSurfaceTarget = (target: SurfaceTarget | CombTarget): target is SurfaceTarget =>
  target.kind === "component" || target.kind === "allBodies" || target.kind === "faces";

/** The sketch step with this id (the timeline step, not a step inside a sketch), or undefined. */
export function sketchStepOf(doc: HalfCubeDocument, id: string): SketchFeature | undefined {
  const f = doc.timeline.find((step) => step.id === id);
  return f && f.type === "sketch" ? f : undefined;
}

const bodyIdsOfDocument = (doc: HalfCubeDocument): Set<string> => new Set(doc.components.flatMap((c) => c.bodies.map((b) => b.id)));
const hiddenBodyIds = (doc: HalfCubeDocument): Set<string> => new Set(doc.components.flatMap((c) => c.bodies.filter((b) => !b.visible).map((b) => b.id)));

function pushGap(gaps: TargetGap[], gap: TargetGap): void {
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

/** Every gap of an entry's target (structural and soft); empty when everything it names exists. */
export function targetGaps(doc: HalfCubeDocument, analysis: Analysis): TargetGap[] {
  return analysis.kind === "curvatureComb" ? resolveCombTarget(doc, analysis.target).gaps : resolveSurfaceTarget(doc, analysis.target).gaps;
}

/**
 * The entries that must lose their eye when entry `shownId` is shown (or is created or retargeted while shown): per body only one
 * zebra or curvature map colours it at a time, the one shown last wins. A comb is neither hidden nor does it hide anything.
 * Entries that share no body with it keep their eye. The list is in document order; empty when nothing conflicts or the id is
 * not a colouring entry of the document.
 */
export function entriesToHideWhenShowing(doc: HalfCubeDocument, shownId: string): string[] {
  const list = doc.analyses ?? [];
  const shown = list.find((a) => a.id === shownId);
  if (!shown || !isColouring(shown)) return [];
  const covered = new Set(resolveSurfaceTarget(doc, shown.target).bodies);
  if (covered.size === 0) return [];
  const hide: string[] = [];
  for (const other of list) {
    if (other.id === shownId || !other.visible || !isColouring(other)) continue;
    if (resolveSurfaceTarget(doc, other.target).bodies.some((b) => covered.has(b))) hide.push(other.id);
  }
  return hide;
}

export interface PruneResult {
  doc: HalfCubeDocument;
  /** Ids of entries that were removed because nothing they pointed at is left. */
  removed: string[];
  /** Ids of entries that stay but lost some of their references. */
  trimmed: string[];
}

/**
 * The document with every structural dangling reference of the analyses taken out: a face or edge of a deleted body is dropped from
 * its list, and an entry whose component or sketch is gone, or whose list is empty afterwards, is removed. Soft gaps (face and edge
 * names, curve ids inside a sketch) are left alone. A document that needs nothing is returned as it is. Call it in the same undo
 * step as the delete of a body, a component or a sketch step.
 */
export function pruneAnalyses(doc: HalfCubeDocument): PruneResult {
  const list = doc.analyses;
  if (!list || list.length === 0) return { doc, removed: [], trimmed: [] };
  const bodies = bodyIdsOfDocument(doc);
  const removed: string[] = [];
  const trimmed: string[] = [];
  const kept: Analysis[] = [];
  for (const analysis of list) {
    const next = pruneOne(doc, bodies, analysis);
    if (next === null) removed.push(analysis.id);
    else {
      if (next !== analysis) trimmed.push(analysis.id);
      kept.push(next);
    }
  }
  if (removed.length === 0 && trimmed.length === 0) return { doc, removed, trimmed };
  const out = { ...doc };
  if (kept.length > 0) out.analyses = kept;
  else delete out.analyses;
  return { doc: out, removed, trimmed };
}

/** The entry without its dead references, the same object when nothing was dead, null when nothing is left. */
function pruneOne(doc: HalfCubeDocument, bodies: ReadonlySet<string>, analysis: Analysis): Analysis | null {
  if (analysis.kind === "curvatureComb") {
    const target = analysis.target;
    if (target.kind === "edges") {
      const edges = target.edges.filter((e) => bodies.has(e.body));
      if (edges.length === 0) return null;
      return edges.length === target.edges.length ? analysis : { ...analysis, target: { ...target, edges } };
    }
    return sketchStepOf(doc, target.sketch) ? analysis : null;
  }
  const target = analysis.target;
  if (target.kind === "component") return doc.components.some((c) => c.id === target.component) ? analysis : null;
  if (target.kind === "allBodies") return analysis;
  const faces = target.faces.filter((f) => bodies.has(f.body));
  if (faces.length === 0) return null;
  return faces.length === target.faces.length ? analysis : { ...analysis, target: { ...target, faces } };
}
