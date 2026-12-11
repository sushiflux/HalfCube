// The analysis entries of the document: every edit of them (create, rename, change settings or target, show and hide, delete), each one undo
// step through the store, like the saved views. What differs between the kinds (defaults, setting names, targets) comes from their rules
// (analyses/<kind>/rules.ts). The engine never reads the entries; model.sync ignores a commit that changes only them.
//
// An edit that cannot be made is refused and nothing is committed (a result with ok false and the reason, never a throw), so a
// window can show the reason at the right field. The target of an entry is checked against the document: a component, body or
// sketch step it names must exist (see analysis-targets.ts for what happens when one is deleted later). The rules "per body only
// one entry shows its colours" and "one cut at a time" are applied in the same undo step as the edit that causes the conflict: the entry that is
// shown, created or retargeted last keeps its eye, the entries it displaces lose theirs (listed in `hidden` of the result).
import { rulesOf } from "../analyses/rules.ts";
import type { AnalysisKind, AnalysisOf, AnalysisTarget, SettingsOf } from "../analyses/types.ts";
import { analysesOf, analysisIssues, analysisNameIssue, MAX_ANALYSES, MAX_ANALYSIS_NAME_LENGTH } from "./analysis-rules.ts";
import { entriesToHideWhenShowing } from "./analysis-targets.ts";
import type { DocumentStore } from "./store.ts";
import type { Analysis, HalfCubeDocument, SurfaceTarget } from "./types.ts";
import { analysisSchemaProblems } from "./validate.ts";

// The start values of the settings live with the kinds; the names stay importable from here.
export { COMB_DEFAULTS, type CombSettings } from "../analyses/curvatureComb/rules.ts";
export { CURVATURE_MAP_DEFAULTS, curvatureKindPatch, DEFAULT_CURVATURE_RANGE, DEFAULT_MANUAL_BOUND, defaultRangeFor, type CurvatureMapSettings } from "../analyses/curvatureMap/rules.ts";
export { ZEBRA_DEFAULTS, type ZebraSettings } from "../analyses/zebra/rules.ts";

/** A fresh copy of the default settings of a kind (nothing is shared with the constants, so an edit can never change them). */
export function defaultSettings<K extends AnalysisKind>(kind: K): SettingsOf<K> {
  return rulesOf(kind).defaults() as SettingsOf<K>;
}

/** The target a new zebra or curvature map starts with: the component the user works in (the entry then keeps it). */
export const defaultSurfaceTarget = (activeComponent: string): SurfaceTarget => ({ kind: "component", component: activeComponent });

/** The setting names of a kind, which the settings patch is checked against. */
const settingKeys = (kind: AnalysisKind): readonly string[] => Object.keys(rulesOf(kind).defaults());

/** What a new entry is made of. name is what the user sees (the window builds it with nextAnalysisName); settings fill in over the defaults. */
export type NewAnalysis = {
  [K in AnalysisKind]: { kind: K; name: string; target: AnalysisOf<K>["target"]; settings?: Partial<SettingsOf<K>>; visible?: boolean };
}[AnalysisKind];

/** A change of settings: only the fields named change; a range is replaced as a whole. The names must belong to the entry's kind. */
export type AnalysisSettingsPatch = { [K in AnalysisKind]: Partial<SettingsOf<K>> }[AnalysisKind];

/**
 * Why an edit was refused (nothing was committed): the name is not allowed, the target is wrong or does not exist, a setting is out of
 * its limits or not a setting of the kind (each with a text per problem), the list is full, or no entry has the id.
 */
export type AnalysisEditFailure =
  | { ok: false; reason: "invalid_name"; problems: string[] }
  | { ok: false; reason: "invalid_target"; problems: string[] }
  | { ok: false; reason: "invalid_settings"; problems: string[] }
  | { ok: false; reason: "too_many"; limit: number }
  | { ok: false; reason: "not_found"; id: string };

type Failure<R extends AnalysisEditFailure["reason"]> = Extract<AnalysisEditFailure, { reason: R }>;
type Invalid = Failure<"invalid_name" | "invalid_target" | "invalid_settings">;

/** An edit that went through: the entry as it is now, whether the document changed at all, and the entries that lost their eye for it. */
export interface AnalysisEdited {
  ok: true;
  analysis: Analysis;
  changed: boolean;
  /** Ids of the entries that were hidden in the same undo step because this one displaces them (they colour a body it colours, or they are the other cut). */
  hidden: string[];
}

const findIn = (doc: HalfCubeDocument, id: string): Analysis | undefined => analysesOf(doc).find((a) => a.id === id);

/**
 * Checks an entry as it would be stored: the schema (types, enums, numeric limits), then the rules against the document (name,
 * non-empty lists, range, references that exist). Returns the first group of problems by priority name, target, settings; null = fine.
 * Problems are technical texts with the path "analysis.…".
 */
function invalidEntry(doc: HalfCubeDocument, entry: Analysis): Invalid | null {
  const schema = analysisSchemaProblems(entry, "analysis");
  const issues = schema.length === 0 ? analysisIssues(doc, entry, "analysis").map((i) => ({ field: i.field, text: i.text })) : schema.map((text) => ({ field: fieldOfPath(text), text }));
  for (const field of ["name", "target", "settings"] as const) {
    const problems = issues.filter((i) => i.field === field).map((i) => i.text);
    if (problems.length) return { ok: false, reason: `invalid_${field}`, problems };
  }
  return null;
}

/** The part of an entry a schema problem is about, by the path at the start of its text. */
const fieldOfPath = (text: string): "name" | "target" | "settings" => (text.startsWith("analysis.name") ? "name" : text.startsWith("analysis.target") ? "target" : "settings");

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && sameValue(x[k], y[k]));
}

/**
 * Writes an entry (appended, or in place of the one with its id) as one undo step. With applyRule the entry's colours win: other
 * colouring entries on the same bodies lose their eye in the same commit. Returns the ids that lost it.
 */
function commitEntry(store: DocumentStore, next: Analysis, mode: "append" | "replace", applyRule: boolean): string[] {
  let hidden: string[] = [];
  store.commit((d) => {
    const list = analysesOf(d);
    const analyses = mode === "append" ? [...list, next] : list.map((a) => (a.id === next.id ? next : a));
    const written: HalfCubeDocument = { ...d, analyses };
    hidden = applyRule && next.visible ? entriesToHideWhenShowing(written, next.id) : [];
    return hidden.length === 0 ? written : { ...written, analyses: analyses.map((a) => (hidden.includes(a.id) ? { ...a, visible: false } : a)) };
  });
  return hidden;
}

/**
 * Makes a new entry from the defaults of its kind, the target and the given settings, appended to the list (one undo step), with an
 * id from the document counter. Visible by default; a visible zebra or curvature map hides the ones it displaces (see `hidden`).
 */
export function createAnalysis(store: DocumentStore, input: NewAnalysis): { ok: true; analysis: Analysis; hidden: string[] } | Invalid | Failure<"too_many"> {
  const doc = store.getSnapshot();
  if (analysesOf(doc).length >= MAX_ANALYSES) return { ok: false, reason: "too_many", limit: MAX_ANALYSES };
  const unknown = unknownSettings(input.kind, input.settings);
  if (unknown.length) return { ok: false, reason: "invalid_settings", problems: unknown };
  // "a0" can never be an id of the document (the counter starts at 1); the real id is taken only for an entry that passes.
  const draft = entryOf("a0", input);
  const bad = invalidEntry(doc, draft);
  if (bad) return bad;
  const analysis: Analysis = { ...draft, id: store.newId("a") };
  const hidden = commitEntry(store, analysis, "append", true);
  return { ok: true, analysis: findIn(store.getSnapshot(), analysis.id) ?? analysis, hidden };
}

function entryOf(id: string, input: NewAnalysis): Analysis {
  const base = { id, kind: input.kind, name: input.name.trim(), visible: input.visible ?? true, target: input.target };
  // The parts belong together by the type of the input; invalidEntry checks the whole against the schema.
  return { ...base, ...defaultSettings(input.kind), ...input.settings } as Analysis;
}

function unknownSettings(kind: AnalysisKind, settings: object | undefined): string[] {
  const known = settingKeys(kind);
  return Object.keys(settings ?? {})
    .filter((k) => !known.includes(k))
    .map((k) => `analysis.${k} is not a setting of a ${kind} entry (it has ${known.join(", ")}).`);
}

/** "component, allBodies or faces": the target kinds of an entry as a message lists them. */
const orList = (words: readonly string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]!}`);

/** Gives an entry another name (trimmed). The same name changes nothing: no undo step. */
export function renameAnalysis(store: DocumentStore, id: string, name: string): AnalysisEdited | Failure<"invalid_name" | "not_found"> {
  const entry = findIn(store.getSnapshot(), id);
  if (!entry) return { ok: false, reason: "not_found", id };
  const trimmed = name.trim();
  const issue = analysisNameIssue(trimmed);
  if (issue) {
    const text = issue === "empty" ? "analysis.name must not be empty." : `analysis.name is ${trimmed.length} characters long; a name has at most ${MAX_ANALYSIS_NAME_LENGTH}.`;
    return { ok: false, reason: "invalid_name", problems: [text] };
  }
  if (trimmed === entry.name) return { ok: true, analysis: entry, changed: false, hidden: [] };
  const next: Analysis = { ...entry, name: trimmed };
  commitEntry(store, next, "replace", false);
  return { ok: true, analysis: next, changed: true, hidden: [] };
}

/**
 * Changes some settings of an entry (one undo step): spacing, range, accuracy, teeth and so on. A value that is stored already changes
 * nothing. A name that is not a setting of the entry's kind, or a value outside the limits, is refused as invalid_settings.
 */
export function updateAnalysisSettings(store: DocumentStore, id: string, patch: AnalysisSettingsPatch): AnalysisEdited | Failure<"invalid_settings" | "not_found"> {
  const doc = store.getSnapshot();
  const entry = findIn(doc, id);
  if (!entry) return { ok: false, reason: "not_found", id };
  const unknown = unknownSettings(entry.kind, patch);
  if (unknown.length) return { ok: false, reason: "invalid_settings", problems: unknown };
  const record = entry as unknown as Record<string, unknown>;
  const touched = Object.entries(patch).filter(([k, v]) => v !== undefined && !sameValue(record[k], v));
  if (touched.length === 0) return { ok: true, analysis: entry, changed: false, hidden: [] };
  const next: Analysis = { ...entry, ...Object.fromEntries(touched) };
  const bad = invalidEntry(doc, next);
  if (bad) return { ok: false, reason: "invalid_settings", problems: bad.problems };
  commitEntry(store, next, "replace", false);
  return { ok: true, analysis: next, changed: true, hidden: [] };
}

/**
 * Points an entry at another target (one undo step). The target must be one the entry's kind can have (faces and component for a zebra
 * or a map, edges and sketch curves for a comb) and exist in the document. A visible zebra or map that now covers bodies another visible
 * one colours takes them over (the other loses its eye, see `hidden`).
 */
export function setAnalysisTarget(store: DocumentStore, id: string, target: AnalysisTarget): AnalysisEdited | Failure<"invalid_target" | "not_found"> {
  const doc = store.getSnapshot();
  const entry = findIn(doc, id);
  if (!entry) return { ok: false, reason: "not_found", id };
  const allowed = rulesOf(entry.kind).targets.kinds;
  if (!allowed.includes(target.kind)) {
    return { ok: false, reason: "invalid_target", problems: [`analysis.target of a ${entry.kind} entry must be ${orList(allowed)}, got "${target.kind}".`] };
  }
  if (sameValue(entry.target, target)) return { ok: true, analysis: entry, changed: false, hidden: [] };
  const next = { ...entry, target } as Analysis;
  const bad = invalidEntry(doc, next);
  if (bad) return { ok: false, reason: "invalid_target", problems: bad.problems };
  const hidden = commitEntry(store, next, "replace", true);
  return { ok: true, analysis: findIn(store.getSnapshot(), id) ?? next, changed: true, hidden };
}

/**
 * The eye of the entry in the browser tree (one undo step). Showing a zebra or curvature map hides every other one that colours a
 * body it covers (the one shown last wins); a comb is shown and hidden on its own. The state it has already changes nothing.
 */
export function setAnalysisVisible(store: DocumentStore, id: string, visible: boolean): AnalysisEdited | Failure<"not_found"> {
  const entry = findIn(store.getSnapshot(), id);
  if (!entry) return { ok: false, reason: "not_found", id };
  if (entry.visible === visible) return { ok: true, analysis: entry, changed: false, hidden: [] };
  const next: Analysis = { ...entry, visible };
  const hidden = commitEntry(store, next, "replace", true);
  return { ok: true, analysis: next, changed: true, hidden };
}

/** Removes an entry (one undo step); a document without entries carries no field at all, like one that never had any. */
export function deleteAnalysis(store: DocumentStore, id: string): { ok: true; analysis: Analysis } | Failure<"not_found"> {
  const entry = findIn(store.getSnapshot(), id);
  if (!entry) return { ok: false, reason: "not_found", id };
  store.commit((d) => {
    const analyses = analysesOf(d).filter((a) => a.id !== id);
    if (analyses.length > 0) return { ...d, analyses };
    const rest = { ...d };
    delete rest.analyses;
    return rest;
  });
  return { ok: true, analysis: entry };
}
