// Whether a changed value leaves the document valid: a parameter or a model value that a formula, or the user directly, gives a value the
// document check refuses (a pattern count of 1 or 2.5, a count that leaves no copy because the other places are left out). The change is then
// refused with a reason the interface words itself (model/expression-texts.ts), before anything is committed; the document check's own
// sentences (English, with paths of the document) travel along only as details for the copy button and for command answers.
//
// Pure functions of the document, run in Node like the rest of the document layer.
import type { BindingRefusal } from "./expression-bindings.ts";
import { patternCopies } from "./kinds/pattern.ts";
import type { Feature, HalfCubeDocument, PatternFeature } from "./types.ts";
import { documentProblems } from "./validate.ts";

/** What a changed value would break, as far as the interface can say it in its own words. */
export type DocumentValueProblem =
  /** A count of a pattern that is no whole number. */
  | { readonly code: "patternCountNotWhole"; readonly step: string; readonly stepName: string; readonly field: "count1" | "count2" }
  /** A whole count of a pattern below 2 (the source's place included). */
  | { readonly code: "patternCountSmall"; readonly step: string; readonly stepName: string; readonly field: "count1" | "count2"; readonly value: number }
  /** Every place of a pattern but the source's is left out: the pattern would copy nothing. */
  | { readonly code: "patternNoCopy"; readonly step: string; readonly stepName: string }
  /** Another problem of a step. */
  | { readonly code: "step"; readonly step: string; readonly stepName: string }
  /** A problem of the document that belongs to no step. */
  | { readonly code: "document" };

/** The index of the step a problem sentence of the document check names ("document.timeline[3].count1 (f9) …"), or null. */
function stepIndexOf(text: string): number | null {
  const m = /document\.timeline\[(\d+)\]/.exec(text);
  return m ? Number(m[1]) : null;
}

/** The most telling problem of a pattern step that the document check refuses. */
function patternProblem(f: PatternFeature): DocumentValueProblem {
  const base = { step: f.id, stepName: f.name };
  const counts: ["count1" | "count2", number | undefined][] = [
    ["count1", f.count1.value],
    ["count2", f.count2?.value],
  ];
  for (const [field, value] of counts) {
    if (value === undefined) continue;
    if (!Number.isInteger(value)) return { code: "patternCountNotWhole", ...base, field };
    if (value < 2) return { code: "patternCountSmall", ...base, field, value };
  }
  if (patternCopies(f) < 1) return { code: "patternNoCopy", ...base };
  return { code: "step", ...base };
}

function stepProblem(f: Feature): DocumentValueProblem {
  return f.type === "pattern" ? patternProblem(f) : { code: "step", step: f.id, stepName: f.name };
}

/**
 * The refusal of a change from `before` to `after` (both whole documents; `after` with every formula settled), when `after` has problems the
 * document check finds that `before` did not have: one problem per step it names, in timeline order, plus one for problems that belong to no
 * step. Null when the change leaves the document as valid as it was.
 */
export function documentRefusal(before: HalfCubeDocument, after: HalfCubeDocument): BindingRefusal | null {
  const found = documentProblems(after);
  if (found.length === 0) return null;
  const had = new Set(documentProblems(before));
  const fresh = found.filter((text) => !had.has(text));
  if (fresh.length === 0) return null;
  const problems: DocumentValueProblem[] = [];
  const seen = new Set<string>();
  for (const text of fresh) {
    const index = stepIndexOf(text);
    const step = index === null ? undefined : after.timeline[index];
    const key = step ? step.id : "";
    if (seen.has(key)) continue;
    seen.add(key);
    problems.push(step ? stepProblem(step) : { code: "document" });
  }
  return { kind: "document", problems, details: fresh };
}
