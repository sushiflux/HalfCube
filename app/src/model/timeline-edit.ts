// Editing the timeline: deleting steps with what depends on them, switching steps off (suppressing), the rollback marker, and names.
// Pure functions of the document plus thin wrappers that commit the result to the store as exactly one undo step; the commands
// timeline.delete, timeline.setSuppressed, timeline.rollTo and timeline.rename and the menus of the timeline and the browser tree
// all call these.
//
// What depends on what is what the engine calls "needs" (steps/registry.ts, StepDescriptor.needs): the sketch of a profile, the step that
// makes the body a step reads or changes, the step a face name starts with. Nothing else is guessed: a reference is never moved to
// another step when a step goes away, and nothing is matched by likeness. A step whose formulas use values (dimensions, formula fields)
// of a step that goes is a dependent too, because its value could not be calculated any more; a formula of a parameter or of a step that
// stays blocks the delete instead (the parameter is the user's own, so it is not deleted with a sketch).
import { pruneAnalyses } from "../document/analysis-targets.ts";
import { removalRefusal, slotsOfSteps, stepFormulaUses, type BindingRefusal } from "../document/expression-bindings.ts";
import type { DocumentStore } from "../document/store.ts";
import type { Feature, HalfCubeDocument } from "../document/types.ts";
import { stepFor } from "../steps/registry.ts";

// ---------------------------------------------------------------------------------------------------------------------
// What depends on what

/** The earlier steps a step cannot exist without (the engine's list of needs for its kind). */
export function needsOf(doc: HalfCubeDocument, feature: Feature): readonly string[] {
  return stepFor(feature).needs(feature, doc);
}

/**
 * The steps that go with the given ones, in timeline order, the given ones included: every later step that needs one of them, and with
 * formulas = true every later step whose formulas use a value of one of them. A single pass in timeline order is enough, because a step
 * only ever needs earlier steps. Ids that are no step are ignored.
 */
function reach(doc: HalfCubeDocument, start: readonly string[], formulas: boolean): string[] {
  const gone = new Set(start.filter((id) => doc.timeline.some((f) => f.id === id)));
  const first = doc.timeline.findIndex((f) => gone.has(f.id));
  if (first < 0) return [];
  const uses = formulas ? stepFormulaUses(doc) : new Map<string, Set<string>>();
  for (const f of doc.timeline.slice(first + 1)) {
    if (gone.has(f.id)) continue;
    const used = uses.get(f.id);
    if (needsOf(doc, f).some((id) => gone.has(id)) || (used !== undefined && [...used].some((id) => gone.has(id)))) gone.add(f.id);
  }
  return doc.timeline.filter((f) => gone.has(f.id)).map((f) => f.id);
}

/** The later steps that depend on a step (what deleting it takes along), in timeline order; the step itself is not in the list. */
export function dependentsOf(doc: HalfCubeDocument, stepId: string): string[] {
  return reach(doc, [stepId], true).filter((id) => id !== stepId);
}

/** The later steps that are suppressed with a step because they need it (the engine's rule, formulas do not count); the step itself is not in the list. */
export function suppressedWith(doc: HalfCubeDocument, stepId: string): string[] {
  return reach(doc, [stepId], false).filter((id) => id !== stepId);
}

// ---------------------------------------------------------------------------------------------------------------------
// Deleting

/** What a delete takes and changes, for the question before it and for the answer of the command. */
export interface DeleteImpact {
  /** The steps that were asked for, in timeline order. */
  requested: string[];
  /** The steps that go with them because they depend on them, in timeline order. */
  dependents: string[];
  /** Bodies that go: those the deleted steps made. */
  removedBodies: string[];
  /** Bodies that stay but change: those a deleted step joined into. */
  changedBodies: string[];
  /** Analysis entries that went because nothing they pointed at is left. */
  removedAnalyses: string[];
  /** Analysis entries that stay but lost some of their references. */
  trimmedAnalyses: string[];
}

export type DeleteRefusal =
  /** An id is no step of the timeline. */
  | { reason: "not_found"; id: string }
  /** A formula that stays (of a parameter, or of a step that does not go) uses a value of a step that goes. */
  | { reason: "formula_in_use"; refusal: BindingRefusal };

export type DeletePlan = { ok: true; impact: DeleteImpact; doc: HalfCubeDocument } | { ok: false; refusal: DeleteRefusal };

/**
 * The document without the given steps and everything that depends on them, and what that takes. The bodies the deleted steps made go too, the
 * analysis entries that pointed at them are cleaned up, and a rollback marker that stood before a deleted step moves to the next step that is
 * left (to the end when there is none). Refused when a formula that stays uses a value of a step that goes; nothing is changed then.
 */
export function planDelete(doc: HalfCubeDocument, ids: readonly string[]): DeletePlan {
  for (const id of ids) if (!doc.timeline.some((f) => f.id === id)) return { ok: false, refusal: { reason: "not_found", id } };
  const all = reach(doc, ids, true);
  const goes = new Set(all);
  const refusal = removalRefusal(doc, slotsOfSteps(doc, goes));
  if (refusal) return { ok: false, refusal: { reason: "formula_in_use", refusal } };

  const removedBodies = doc.components.flatMap((c) => c.bodies.filter((b) => goes.has(b.createdBy)).map((b) => b.id));
  const changed = new Set<string>();
  for (const f of doc.timeline) if (goes.has(f.id)) for (const body of stepFor(f).changesBodies(f)) changed.add(body);
  const changedBodies = [...changed].filter((id) => !removedBodies.includes(id) && doc.components.some((c) => c.bodies.some((b) => b.id === id)));

  const timeline = doc.timeline.filter((f) => !goes.has(f.id));
  const next: HalfCubeDocument = {
    ...doc,
    timeline,
    components: doc.components.map((c) => (c.bodies.some((b) => goes.has(b.createdBy)) ? { ...c, bodies: c.bodies.filter((b) => !goes.has(b.createdBy)) } : c)),
  };
  delete next.rollbackBefore;
  if (doc.rollbackBefore !== undefined) {
    const marker = goes.has(doc.rollbackBefore)
      ? doc.timeline.slice(doc.timeline.findIndex((f) => f.id === doc.rollbackBefore)).find((f) => !goes.has(f.id))?.id
      : doc.rollbackBefore;
    if (marker !== undefined) next.rollbackBefore = marker;
  }
  const pruned = pruneAnalyses(next);
  const requested = new Set(ids);
  return {
    ok: true,
    doc: pruned.doc,
    impact: {
      requested: all.filter((id) => requested.has(id)),
      dependents: all.filter((id) => !requested.has(id)),
      removedBodies,
      changedBodies,
      removedAnalyses: pruned.removed,
      trimmedAnalyses: pruned.trimmed,
    },
  };
}

export type DeleteResult = { ok: true; impact: DeleteImpact } | { ok: false; refusal: DeleteRefusal };

/** Deletes the steps and what depends on them as one undo step (see planDelete). */
export function deleteSteps(store: DocumentStore, ids: readonly string[]): DeleteResult {
  const plan = planDelete(store.getSnapshot(), ids);
  if (!plan.ok) return plan;
  if (plan.doc !== store.getSnapshot()) store.commit(plan.doc);
  return { ok: true, impact: plan.impact };
}

// ---------------------------------------------------------------------------------------------------------------------
// Suppressing

/** The document with the steps switched off (suppressed true) or on again; the flag is stored only while it is true. The same document when nothing changes. */
export function withSuppressed(doc: HalfCubeDocument, ids: readonly string[], suppressed: boolean): HalfCubeDocument {
  const wanted = new Set(ids);
  let changed = false;
  const timeline = doc.timeline.map((f): Feature => {
    if (!wanted.has(f.id) || (f.suppressed === true) === suppressed) return f;
    changed = true;
    const next = { ...f };
    if (suppressed) next.suppressed = true;
    else delete next.suppressed;
    return next;
  });
  return changed ? { ...doc, timeline } : doc;
}

export type SuppressResult =
  | { ok: true; changed: boolean; steps: string[]; /** Later steps that are suppressed with them because they need them (empty when switching on). */ alsoSuppressed: string[] }
  | { ok: false; reason: "not_found"; id: string };

/** Switches the steps off or on as one undo step. A step that is switched on again but still needs a suppressed step stays suppressed (the engine says so). */
export function setSuppressed(store: DocumentStore, ids: readonly string[], suppressed: boolean): SuppressResult {
  const before = store.getSnapshot();
  for (const id of ids) if (!before.timeline.some((f) => f.id === id)) return { ok: false, reason: "not_found", id };
  const next = withSuppressed(before, ids, suppressed);
  const steps = before.timeline.filter((f) => ids.includes(f.id)).map((f) => f.id);
  if (next === before) return { ok: true, changed: false, steps, alsoSuppressed: [] };
  store.commit(next);
  const also = suppressed ? [...new Set(steps.flatMap((id) => suppressedWith(next, id)))].filter((id) => !steps.includes(id)) : [];
  return { ok: true, changed: true, steps, alsoSuppressed: before.timeline.filter((f) => also.includes(f.id)).map((f) => f.id) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The rollback marker

export type RollResult = { ok: true; changed: boolean; before: string | null } | { ok: false; reason: "not_found"; id: string };

/**
 * Puts the rollback marker just before a step (the step and everything after it are not built) or, with null, at the end (every step is
 * built, no marker is stored). One undo step; the same position again changes nothing.
 */
export function rollTo(store: DocumentStore, before: string | null): RollResult {
  const doc = store.getSnapshot();
  if (before !== null && !doc.timeline.some((f) => f.id === before)) return { ok: false, reason: "not_found", id: before };
  if ((doc.rollbackBefore ?? null) === before) return { ok: true, changed: false, before };
  const next: HalfCubeDocument = { ...doc };
  if (before === null) delete next.rollbackBefore;
  else next.rollbackBefore = before;
  store.commit(next);
  return { ok: true, changed: true, before };
}

/** The step the marker stands before, or null when it stands at the end. */
export const markerOf = (doc: Pick<HalfCubeDocument, "timeline" | "rollbackBefore">): string | null =>
  doc.rollbackBefore !== undefined && doc.timeline.some((f) => f.id === doc.rollbackBefore) ? doc.rollbackBefore : null;

// ---------------------------------------------------------------------------------------------------------------------
// Names

/** The longest name of a step or a body. */
export const MAX_NAME_LENGTH = 64;

export type NameError =
  /** Nothing typed (or only spaces). */
  | "empty"
  | "tooLong"
  /** A line break or another control character. */
  | "control"
  /** Another step (or body) has the name, ignoring case and spaces at the ends. */
  | "duplicate";

/** The name as it is stored: spaces at the ends are not part of it. */
export const normalizeName = (text: string): string => text.trim();

const nameKey = (name: string): string => name.normalize("NFC").trim().toLowerCase();

function nameProblem(taken: readonly { id: string; name: string }[], text: string, exceptId: string | undefined): NameError | null {
  const name = normalizeName(text);
  if (name === "") return "empty";
  if (name.length > MAX_NAME_LENGTH) return "tooLong";
  if (/\p{Cc}/u.test(name)) return "control";
  const key = nameKey(name);
  return taken.some((t) => t.id !== exceptId && nameKey(t.name) === key) ? "duplicate" : null;
}

/** What is wrong with a name for a step (null: fine). The names of the steps are unique, whatever their kind: the timeline would not say which one is meant otherwise. */
export const stepNameError = (doc: HalfCubeDocument, text: string, exceptId?: string): NameError | null => nameProblem(doc.timeline, text, exceptId);

/** What is wrong with a name for a body (null: fine). The names of the bodies are unique among bodies. */
export const bodyNameError = (doc: HalfCubeDocument, text: string, exceptId?: string): NameError | null =>
  nameProblem(doc.components.flatMap((c) => c.bodies), text, exceptId);

export type RenameResult =
  | { ok: true; changed: boolean; name: string }
  | { ok: false; reason: "not_found"; id: string }
  | { ok: false; reason: "name"; error: NameError; name: string };

/** Gives a step a new name as one undo step. The same name again changes nothing. */
export function renameStep(store: DocumentStore, id: string, text: string): RenameResult {
  const doc = store.getSnapshot();
  const feature = doc.timeline.find((f) => f.id === id);
  if (!feature) return { ok: false, reason: "not_found", id };
  const name = normalizeName(text);
  if (name === feature.name) return { ok: true, changed: false, name };
  const error = stepNameError(doc, text, id);
  if (error) return { ok: false, reason: "name", error, name };
  store.commit({ ...doc, timeline: doc.timeline.map((f) => (f.id === id ? { ...f, name } : f)) });
  return { ok: true, changed: true, name };
}

/** Gives a body a new name as one undo step. */
export function renameBody(store: DocumentStore, id: string, text: string): RenameResult {
  const doc = store.getSnapshot();
  const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === id);
  if (!body) return { ok: false, reason: "not_found", id };
  const name = normalizeName(text);
  if (name === body.name) return { ok: true, changed: false, name };
  const error = bodyNameError(doc, text, id);
  if (error) return { ok: false, reason: "name", error, name };
  store.commit({ ...doc, components: doc.components.map((c) => (c.bodies.some((b) => b.id === id) ? { ...c, bodies: c.bodies.map((b) => (b.id === id ? { ...b, name } : b)) } : c)) });
  return { ok: true, changed: true, name };
}
