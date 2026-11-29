// The rules for analysis entries that the JSON schema cannot say: unique ids of the right shape, a name, an upper limit, lists that
// are not empty, a colour range that spans something, and references to components, bodies and sketch steps that exist. The
// schema check (types, enums, numeric limits, which target kinds an entry kind has) comes first and is done by validate.ts; these
// run on a document that passed it. Also the numbering helper for new entries. The texts here are technical (English, like every
// document check); the window words what the user sees itself.
import { isStructuralGap, resolveCombTarget, resolveSurfaceTarget } from "./analysis-targets.ts";
import type { TargetGap } from "./analysis-targets.ts";
import type { Analysis, HalfCubeDocument } from "./types.ts";

/** A sanity limit on the list, like the one on views: the list is read back into memory whole. */
export const MAX_ANALYSES = 200;

/** The longest name of an entry, in characters. */
export const MAX_ANALYSIS_NAME_LENGTH = 80;

/** Ids of entries: the kind letter a and a number from the document counter. */
export const ANALYSIS_ID_PATTERN = /^a\d+$/;

/** The kinds in the order the "Analyse" menu lists them. */
export const ANALYSIS_KINDS = ["zebra", "curvatureMap", "curvatureComb"] as const satisfies readonly Analysis["kind"][];

/** The analyses of the document (an empty list for a document without any). */
export const analysesOf = (doc: HalfCubeDocument): readonly Analysis[] => doc.analyses ?? [];

/** What is wrong with a name typed for an entry, or null: "empty" (nothing but spaces) or "too_long". */
export function analysisNameIssue(name: string): "empty" | "too_long" | null {
  if (name.trim() === "") return "empty";
  return name.length > MAX_ANALYSIS_NAME_LENGTH ? "too_long" : null;
}

/** Which part of an entry a problem is about, so a window can show it at the right field. */
export type IssueField = "name" | "target" | "settings";
export interface AnalysisIssue {
  field: IssueField;
  text: string;
}

function gapText(gap: TargetGap, path: string): string {
  switch (gap.kind) {
    case "component":
      return `${path} names the component "${gap.id}", which the document does not have.`;
    case "body":
      return `${path} names the body "${gap.id}", which the document does not have.`;
    case "sketch":
      return `${path} names the sketch step "${gap.id}", which the document does not have.`;
    case "curve":
      return `${path} names the curve "${gap.id}", which sketch "${gap.sketch}" does not have.`;
  }
}

/**
 * Everything wrong with one entry beyond the schema (empty = fine). Only structural gaps count: a persistent face or edge name or a
 * curve id that is not there (yet) is a normal state of an entry that the window shows as missing, not an error of the document.
 */
export function analysisIssues(doc: HalfCubeDocument, analysis: Analysis, path: string): AnalysisIssue[] {
  const out: AnalysisIssue[] = [];
  const add = (field: IssueField, text: string): void => {
    out.push({ field, text });
  };
  const nameIssue = analysisNameIssue(analysis.name);
  if (nameIssue === "empty") add("name", `${path}.name must not be empty.`);
  else if (nameIssue === "too_long") add("name", `${path}.name is ${analysis.name.length} characters long; a name has at most ${MAX_ANALYSIS_NAME_LENGTH}.`);
  if (!ANALYSIS_ID_PATTERN.test(analysis.id)) add("settings", `${path}.id "${analysis.id}" is not an analysis id (the letter a and a number).`);

  if (analysis.kind === "curvatureMap" && !(analysis.range.min < analysis.range.max)) {
    add("settings", `${path}.range.min (${analysis.range.min}) must be less than range.max (${analysis.range.max}).`);
  }
  // The maximum curvature is never negative, so its colour bar runs from 0 (or the stored minimum, when that is above 0) up to range.max.
  if (analysis.kind === "curvatureMap" && analysis.curvature === "max" && !(analysis.range.max > 0)) {
    add("settings", `${path}.range.max (${analysis.range.max}) must be greater than 0 for the maximum curvature, which is never negative.`);
  }

  const at = `${path}.target`;
  const target = analysis.target;
  if (target.kind === "faces" && target.faces.length === 0) add("target", `${at}.faces must name at least one face.`);
  if (target.kind === "edges" && target.edges.length === 0) add("target", `${at}.edges must name at least one edge.`);
  if (target.kind === "sketchCurves" && target.curves.length === 0) add("target", `${at}.curves must name at least one curve.`);
  // The schema already ties each kind to its own target kinds (a zebra never has edges), so only the references are left to check.
  if (analysis.kind === "curvatureComb") {
    for (const gap of resolveCombTarget(doc, analysis.target).gaps) if (isStructuralGap(gap)) add("target", gapText(gap, at));
  } else {
    for (const gap of resolveSurfaceTarget(doc, analysis.target).gaps) add("target", gapText(gap, at));
  }
  return out;
}

/** The rules over the whole list: its size, unique ids, and every entry's own issues. Empty = valid. Paths start with `path`. */
export function analysisProblems(doc: HalfCubeDocument, path = "document.analyses"): string[] {
  const list = analysesOf(doc);
  const out: string[] = [];
  if (list.length > MAX_ANALYSES) out.push(`${path} holds ${list.length} entries; a document holds at most ${MAX_ANALYSES}.`);
  const ids = new Map<string, number>();
  list.forEach((a, i) => {
    const at = `${path}[${i}]`;
    const same = ids.get(a.id);
    if (same !== undefined) out.push(`${at}.id "${a.id}" is also the id of ${path}[${same}]; ids are unique.`);
    else ids.set(a.id, i);
    out.push(...analysisIssues(doc, a, at).map((issue) => issue.text));
  });
  return out;
}

/**
 * A name for a new entry that no entry carries yet: "<base> <n>" with the smallest n above the number of entries of this kind that is
 * free ("Zebra 2" after one zebra). The window passes the base word of the kind in its language ("Zebra", "Krümmungskarte").
 */
export function nextAnalysisName(analyses: readonly Analysis[], kind: Analysis["kind"], base: string): string {
  const taken = new Set(analyses.map((a) => a.name));
  for (let n = analyses.filter((a) => a.kind === kind).length + 1; ; n += 1) {
    const name = `${base} ${n}`;
    if (!taken.has(name)) return name;
  }
}
