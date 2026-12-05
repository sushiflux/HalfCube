// The rules of the step kind "thread": a thread on a cylindrical face of a body, cosmetic (recorded and shown only) or modelled (its groove
// is cut into the body). Only a modelled thread changes the body of its face.
//
// Naming rule 6: the faces of a modelled thread's groove (<step>:flank+, flank-, root, start, end) come in pieces #1, #2 ...
// along the axis, one or more per turn, so their number changes with the length. Another step refers to them only as a set, by the name
// without a piece number (threadSetName); a stored piece name would point at another turn after a change of length.
//
// The twin of the engine's check (engine/src/features/thread.cpp): a standard and a size by name, a pitch, an optional nominal diameter, and
// where the thread lies on the face: over the whole face (full, then nothing else is stored), or a length from an offset at one end.
import type { ThreadFeature } from "../types.ts";
import { faceRef } from "./refs.ts";
import { defineKind } from "./types.ts";

/** The roles of the faces of a modelled thread's groove (the open side lies in the air and is gone after the cut). */
export const THREAD_FACE_ROLES = ["flank+", "flank-", "root", "start", "end"] as const;

/**
 * The set name a reference to a face of a modelled thread stores (naming rule 6): the role name without piece numbers ("f5:flank+" for
 * "f5:flank+#3", also for a piece of a piece "f5:flank+#3#1"); null when the name is no face of a thread groove. `threadSteps` are the ids of the
 * document's modelled thread steps.
 */
export function threadSetName(name: string, threadSteps: ReadonlySet<string>): string | null {
  const colon = name.indexOf(":");
  if (colon <= 0 || !threadSteps.has(name.slice(0, colon))) return null;
  const base = name.replace(/(#\d+)+$/, "");
  const role = base.slice(colon + 1);
  return (THREAD_FACE_ROLES as readonly string[]).includes(role) ? base : null;
}

export const threadRules = defineKind<ThreadFeature>({
  type: "thread",
  refs: (feature) => [faceRef("face", feature.face, feature.modelled)],
  fieldSigns: { pitch: "positive", length: "positive", diameter: "positive" },
  problems: (feature, check) => {
    const at = (field: string) => `${check.path}.${field} (${feature.id})`;
    const out: string[] = [];
    if (feature.standard === "") out.push(`${at("standard")} is empty; a thread names the standard its size comes from.`);
    if (feature.size === "") out.push(`${at("size")} is empty; a thread names its size.`);
    // fieldSigns only bind formulas; the values themselves are checked here, like the engine does.
    const positive = (field: "pitch" | "diameter" | "length", what: string) => {
      const q = feature[field];
      if (q !== undefined && !(q.value > 0)) out.push(`${at(`${field}.value`)} is ${q.value} mm; ${what} must be greater than 0.`);
    };
    positive("pitch", "a pitch");
    positive("diameter", "a nominal diameter");
    positive("length", "a thread length");
    if (feature.full) {
      // Over the whole face: nothing says where the thread starts or how long it is.
      for (const field of ["length", "offset", "reversed"] as const) {
        if (feature[field] !== undefined) out.push(`${at(field)} is given, but the thread runs over the whole face (full); leave it out.`);
      }
    } else {
      if (feature.length === undefined) out.push(`${at("length")} is missing; a thread that is not full needs its length.`);
      if (feature.offset !== undefined && !(feature.offset.value >= 0)) out.push(`${at("offset.value")} is ${feature.offset.value} mm; an offset must be 0 or more.`);
    }
    return out;
  },
});
