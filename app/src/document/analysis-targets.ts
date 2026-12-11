// What the analysis entries point at, by the rules of their kinds (analyses/<kind>/rules.ts): the references that lead nowhere (gaps), the
// cleanup when something an entry points at is deleted, and which entries give way when another one is shown (per body only one colouring
// entry, one cut in the document). Pure functions of the document, no store. How a target is resolved is in analysis-resolve.ts.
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
import { rulesOf } from "../analyses/rules.ts";
import { bodyIdsOfDocument, type TargetGap } from "./analysis-resolve.ts";
import type { Analysis, HalfCubeDocument } from "./types.ts";

export { drawnCurvesOf, isStructuralGap, isSurfaceTarget, meshBodyIds, resolveBodiesTarget, resolveCombTarget, resolveSurfaceTarget, sketchStepOf } from "./analysis-resolve.ts";
export type { ResolveOptions, ResolvedBodiesTarget, ResolvedCombTarget, ResolvedSurfaceTarget, SketchCurveRef, SketchCurveType, TargetGap } from "./analysis-resolve.ts";

/** The entries that colour faces. Of those only one entry per body shows at a time; a comb draws lines and is not one of them. */
export const isColouring = (analysis: Analysis): boolean => rulesOf(analysis.kind).shows === "colours";

/** Every gap of an entry's target (structural and soft); empty when everything it names exists. */
export function targetGaps(doc: HalfCubeDocument, analysis: Analysis): TargetGap[] {
  return rulesOf(analysis.kind).targets.gaps(doc, analysis.target);
}

/**
 * The entries that must lose their eye when entry `shownId` is shown (or is created or retargeted while shown), by what its kind shows: per
 * body only one entry colours it at a time, and the document shows one cut at a time; the one shown last wins. An entry that draws something of
 * its own (a comb) is neither hidden nor does it hide anything. Entries that share no body with a colouring one keep their eye. The list is in
 * document order; empty when nothing conflicts or no entry of the document has the id.
 */
export function entriesToHideWhenShowing(doc: HalfCubeDocument, shownId: string): string[] {
  const list = doc.analyses ?? [];
  const shown = list.find((a) => a.id === shownId);
  if (!shown) return [];
  const { shows } = rulesOf(shown.kind);
  if (shows === "own") return [];
  const rivals = list.filter((a) => a.id !== shownId && a.visible && rulesOf(a.kind).shows === shows);
  if (shows === "cut") return rivals.map((a) => a.id);
  const bodiesOf = (a: Analysis): readonly string[] => rulesOf(a.kind).targets.bodies(doc, a.target);
  const covered = new Set(bodiesOf(shown));
  return rivals.filter((a) => bodiesOf(a).some((b) => covered.has(b))).map((a) => a.id);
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
  const target = rulesOf(analysis.kind).targets.prune(doc, bodies, analysis.target);
  if (target === null) return null;
  return target === analysis.target ? analysis : ({ ...analysis, target } as Analysis);
}
