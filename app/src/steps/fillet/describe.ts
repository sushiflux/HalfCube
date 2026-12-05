// What a face of a body says about the fillet that made it, for the command "Drücken/Ziehen": pressing a fillet face does not move it, it
// opens the fillet step that made it with the set of that face chosen, so the user changes its radius.
//
// A fillet names the faces it makes after what they replace: `<step>:fillet:<edge name>` for the face along an edge, `<step>:corner:<vertex name>` for
// the face that fills a corner (engine/src/features/fillet.cpp). A later step that cuts such a face gives its pieces `#1`, `#2` ...; a later step that
// joins it with another face joins the names with `|`. The edge name is the edge's persistent name in the body before the fillet, so it is either a
// name a set stores (or a piece of one: the stored name followed by `#k`), or the name of an edge the set's tangent chain took along; the set of the
// latter is found once the body before the step is known (FilletCommand.edit with `edge`).
//
// The request to open the step goes through a small store here, which the fillet's UI module (ui.tsx) listens to: the window runs one command at a
// time, and only the fillet's own command knows its dialog. Pure functions and a plain store, run in Node.
import type { FilletFeature, HalfCubeDocument } from "../../document/types.ts";
import { cornerFacePrefix, filletFacePrefix, isFilletFeature } from "./spec.ts";

/** The fillet step a face comes from, and what of the step it stands for. */
export interface FilletFaceTarget {
  /** The id of the fillet step. */
  featureId: string;
  /**
   * The index of the set whose stored edges name the edge of the face (0-based); null when no set names it by itself: the edge was taken along by a
   * chain (`edge` finds its set once the body before the step is known), or the face fills a corner (several sets may meet there).
   */
  set: number | null;
  /** The name of the edge the face replaces (as it was in the body before the step); null for a corner face. */
  edge: string | null;
  /** The name of the vertex a corner face fills; null for a face along an edge. */
  corner: string | null;
}

/** The fillet steps of the document by id. */
function filletSteps(doc: HalfCubeDocument): Map<string, FilletFeature> {
  const out = new Map<string, FilletFeature>();
  for (const f of doc.timeline) if (isFilletFeature(f)) out.set(f.id, f);
  return out;
}

/** Whether a stored edge name reaches the edge name of a face: the same name, or the face's edge is a piece of it (or the face is a piece). */
const reaches = (stored: string, edge: string): boolean => edge === stored || edge.startsWith(`${stored}#`);

/** The text and its beginnings that end before a `|`, longest first: "a|b|c", "a|b", "a". */
function cutsAtBars(text: string): string[] {
  const out = [text];
  for (let i = text.lastIndexOf("|"); i > 0; i = text.lastIndexOf("|", i - 1)) out.push(text.slice(0, i));
  return out;
}

/** The target of a name that begins with the face name of a fillet step; null when it does not. */
function targetOf(name: string, steps: ReadonlyMap<string, FilletFeature>): FilletFaceTarget | null {
  for (const [id, step] of steps) {
    const along = filletFacePrefix(id);
    if (name.startsWith(along) && name.length > along.length) {
      // An edge name may itself hold a `|` (an edge named after the faces it lies between), and a later union may have joined another name behind
      // the face's: the longest beginning that a set names wins; none named, the whole rest is the edge (its chain decides later).
      const rest = name.slice(along.length);
      for (const edge of cutsAtBars(rest)) {
        const set = step.sets.findIndex((s) => s.edges.some((e) => reaches(e.edge, edge)));
        if (set >= 0) return { featureId: id, set, edge, corner: null };
      }
      return { featureId: id, set: null, edge: rest, corner: null };
    }
    const at = cornerFacePrefix(id);
    if (name.startsWith(at) && name.length > at.length) return { featureId: id, set: null, edge: null, corner: name.slice(at.length) };
  }
  return null;
}

/**
 * The fillet step and set a face comes from, by the face's name; null when no fillet step of the document made it. Pure: reads only the document.
 *
 * A face name that joins several names (`a|b`, a later union) is read from each name it joins, the first one a fillet step of the document made counts.
 */
export function filletSetOfFace(doc: HalfCubeDocument, faceName: string): FilletFaceTarget | null {
  const steps = filletSteps(doc);
  if (steps.size === 0) return null;
  const whole = targetOf(faceName, steps);
  if (whole) return whole;
  for (let i = faceName.indexOf("|"); i >= 0; i = faceName.indexOf("|", i + 1)) {
    const found = targetOf(faceName.slice(i + 1), steps);
    if (found) return found;
  }
  return null;
}

/** A request to open a fillet step in its dialog: the step, the set to choose (or the edge whose set is to be chosen). */
export interface FilletEditRequest {
  featureId: string;
  set: number | null;
  edge: string | null;
}

let pending: FilletEditRequest | null = null;
const listeners = new Set<() => void>();

/** Asks the fillet's UI module to open a step (the last request wins; it is taken once). */
export function requestFilletEdit(request: FilletEditRequest): void {
  pending = { ...request };
  for (const l of [...listeners]) l();
}

/** The request that waits, taken out of the store (null when none waits). */
export function takeFilletEditRequest(): FilletEditRequest | null {
  const r = pending;
  pending = null;
  return r;
}

/** Calls the listener whenever a request comes; returns the function that stops it. */
export function subscribeFilletEditRequests(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The entry point of "Drücken/Ziehen" for a fillet face: when a fillet step of the document made the face, asks the fillet's dialog to open that
 * step with the face's set chosen and returns true; otherwise does nothing and returns false (the face is no fillet face, the caller goes on with its
 * own work). The dialog opens when no other command runs (the window runs one at a time; a request while one runs is dropped by the fillet module).
 */
export function openFilletSetOfFace(doc: HalfCubeDocument, faceName: string): boolean {
  const target = filletSetOfFace(doc, faceName);
  if (!target) return false;
  requestFilletEdit({ featureId: target.featureId, set: target.set, edge: target.edge });
  return true;
}
