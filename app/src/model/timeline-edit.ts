// Editing the timeline: deleting steps with what depends on them, switching steps off (suppressing), the rollback marker, moving steps to
// another place, and names.
// Pure functions of the document plus thin wrappers that commit the result to the store as exactly one undo step; the commands
// timeline.delete, timeline.setSuppressed, timeline.rollTo, timeline.move and timeline.rename and the menus of the timeline and the browser tree
// all call these. (Groups of steps are in timeline-groups.ts.)
//
// What depends on what is what the engine calls "needs" (steps/registry.ts, StepDescriptor.needs): the sketch of a profile, the step that
// makes the body a step reads or changes, the step a face name starts with. Nothing else is guessed: a reference is never moved to
// another step when a step goes away, and nothing is matched by likeness. A step whose formulas use values (dimensions, formula fields)
// of a step that goes is a dependent too, because its value could not be calculated any more; a formula of a parameter or of a step that
// stays blocks the delete instead (the parameter is the user's own, so it is not deleted with a sketch).
import { pruneAnalyses } from "../document/analysis-targets.ts";
import { removalRefusal, slotsOfSteps, stepFormulaUses, type BindingRefusal } from "../document/expression-bindings.ts";
import { groupsOf } from "../document/step-groups.ts";
import type { DocumentStore } from "../document/store.ts";
import { withoutHalves } from "../document/text.ts";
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
// Moving steps

/**
 * Why a step cannot go where it was asked to go. Each has its sentence in the UI (steps.timeline.move*); nothing is changed then.
 * - not_found: an id is no step of the timeline;
 * - not_adjacent: the steps asked for do not stand next to each other (a block moves as one);
 * - marker_not_at_end: the rollback marker is not at the end (what is behind it is not built, so its order cannot be judged);
 * - needs_step: the step builds on `blocker` (a profile on its sketch, a step on the body another step makes, a formula on a value of another
 *   step) and would stand before it;
 * - needed_by: `blocker` builds on the step and would stand before it;
 * - leaves_group / enters_group: the move would take a member out of its group or put a step between the members of a group (a group is a run of
 *   neighbours; ungroup first).
 */
export type MoveRefusal =
  | { reason: "not_found"; id: string }
  | { reason: "not_adjacent"; id: string }
  | { reason: "marker_not_at_end" }
  | { reason: "needs_step"; id: string; blocker: string }
  | { reason: "needed_by"; id: string; blocker: string }
  | { reason: "leaves_group"; id: string; group: string }
  | { reason: "enters_group"; id: string; group: string };

export type MovePlan =
  /** changed false: the steps already stand there. firstChanged: the first step of the new order that is not where it was (the rebuild starts there). */
  | { ok: true; changed: boolean; doc: HalfCubeDocument; firstChanged: string | null }
  | { ok: false; refusal: MoveRefusal };

/** What a step must stand after: the steps it needs, and the steps whose values its formulas use. Only steps that exist. */
function standsAfter(doc: HalfCubeDocument, feature: Feature, uses: Map<string, Set<string>>): Set<string> {
  const out = new Set<string>(needsOf(doc, feature));
  for (const id of uses.get(feature.id) ?? []) out.add(id);
  return out;
}

/**
 * Where the steps would stand if the block `ids` (neighbours, in timeline order) went right before step `before`, or to the end with null:
 * the new order of the ids, or null when `before` is one of the block.
 */
function reordered(order: readonly string[], block: ReadonlySet<string>, before: string | null): string[] | null {
  if (before !== null && block.has(before)) return null;
  const rest = order.filter((id) => !block.has(id));
  const at = before === null ? rest.length : rest.indexOf(before);
  if (at < 0) return null;
  return [...rest.slice(0, at), ...order.filter((id) => block.has(id)), ...rest.slice(at)];
}

/**
 * The document with the steps `ids` moved, as one block, to stand right before the step `before` (the end with null). The block keeps its inner
 * order. Refused (nothing changes) when a step would stand before a step it builds on or after a step that builds on it, when the rollback marker
 * is not at the end, when the move would split a group, or when the steps are no neighbours (with `gather` they may stand apart: the move brings them
 * together, for a timeline that shows only some of the steps). A pair that was already in the wrong order before the move does not count (an old document is
 * not locked by it).
 *
 * What builds on what is needsOf (the engine's list of needs for the step kind) and the formulas of steps (stepFormulaUses), the same lists the
 * delete follows through dependentsOf; nothing else is guessed. The engine rebuilds in the order of the timeline, so the new order is all it needs:
 * the steps before the first changed place keep their cache entries.
 */
export function planMove(doc: HalfCubeDocument, ids: readonly string[], before: string | null, options: { gather?: boolean } = {}): MovePlan {
  for (const id of ids) if (!doc.timeline.some((f) => f.id === id)) return { ok: false, refusal: { reason: "not_found", id } };
  if (before !== null && !doc.timeline.some((f) => f.id === before)) return { ok: false, refusal: { reason: "not_found", id: before } };
  const order = doc.timeline.map((f) => f.id);
  const block = new Set(ids);
  const members = order.filter((id) => block.has(id));
  if (members.length === 0) return { ok: true, changed: false, doc, firstChanged: null };
  const first = order.indexOf(members[0]!);
  if (options.gather !== true && members.some((id, i) => order.indexOf(id) !== first + i)) return { ok: false, refusal: { reason: "not_adjacent", id: members[0]! } };
  if (markerOf(doc) !== null) return { ok: false, refusal: { reason: "marker_not_at_end" } };
  const next = reordered(order, block, before);
  if (next === null || next.every((id, i) => id === order[i])) return { ok: true, changed: false, doc, firstChanged: null };

  const was = new Map(order.map((id, i) => [id, i]));
  const now = new Map(next.map((id, i) => [id, i]));
  const uses = stepFormulaUses(doc);
  const head = members[0]!;
  // A pair (a step and one it stands after) is wrong now when the second comes after the first, and counts only when it was right before.
  for (const f of doc.timeline) {
    for (const needed of standsAfter(doc, f, uses)) {
      const a = was.get(needed);
      const b = was.get(f.id);
      if (a === undefined || b === undefined || a > b) continue;
      if (now.get(needed)! < now.get(f.id)!) continue;
      if (!block.has(f.id) && !block.has(needed)) continue;
      // The block's own step is the one the sentence is about; the blocker is the first step in the new order that is in the way.
      return { ok: false, refusal: block.has(f.id) ? { reason: "needs_step", id: f.id, blocker: firstWrong(doc, next, f.id, "needs", uses) } : { reason: "needed_by", id: needed, blocker: firstWrong(doc, next, needed, "dependents", uses) } };
    }
  }
  // A group stays one run of neighbours.
  for (const g of groupsOf(doc)) {
    const spots = g.steps.map((id) => now.get(id)).filter((n): n is number => n !== undefined).sort((x, y) => x - y);
    if (spots.length === 0 || spots.every((n, i) => n === spots[0]! + i)) continue;
    const inside = g.steps.some((id) => block.has(id));
    return { ok: false, refusal: { reason: inside ? "leaves_group" : "enters_group", id: inside ? (ids.find((id) => g.steps.includes(id)) ?? head) : head, group: g.id } };
  }
  const firstAt = next.findIndex((id, i) => id !== order[i]);
  const byId = new Map(doc.timeline.map((f) => [f.id, f]));
  return { ok: true, changed: true, doc: { ...doc, timeline: next.map((id) => byId.get(id)!) }, firstChanged: next[firstAt] ?? null };
}

/**
 * The step in the way in the new order, for the sentence of a refusal: for a step that stands too early the first step it builds on that now
 * comes after it; for a step that now stands after one that builds on it the first of those dependents (dependentsOf, in timeline order) that now
 * comes before it. The first one in the new order is a direct one: a step further down the chain has a nearer one in front of it.
 */
function firstWrong(doc: HalfCubeDocument, next: readonly string[], id: string, side: "needs" | "dependents", uses: Map<string, Set<string>>): string {
  const now = new Map(next.map((n, i) => [n, i]));
  const at = now.get(id)!;
  if (side === "needs") {
    const feature = doc.timeline.find((f) => f.id === id)!;
    const late = [...standsAfter(doc, feature, uses)].filter((n) => (now.get(n) ?? -1) > at).sort((x, y) => now.get(x)! - now.get(y)!);
    return late[0] ?? id;
  }
  const early = dependentsOf(doc, id).filter((n) => (now.get(n) ?? Infinity) < at).sort((x, y) => now.get(x)! - now.get(y)!);
  return early[0] ?? id;
}

export type MoveResult = { ok: true; changed: boolean; firstChanged: string | null } | { ok: false; refusal: MoveRefusal };

/** Moves the steps as one undo step (see planMove). The same place again changes nothing. */
export function moveSteps(store: DocumentStore, ids: readonly string[], before: string | null, options: { gather?: boolean } = {}): MoveResult {
  const plan = planMove(store.getSnapshot(), ids, before, options);
  if (!plan.ok) return plan;
  if (plan.changed) store.commit(plan.doc);
  return { ok: true, changed: plan.changed, firstChanged: plan.firstChanged };
}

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

/** The name as it is stored: spaces at the ends and halves of characters are not part of it. */
export const normalizeName = (text: string): string => withoutHalves(text).trim();

const nameKey = (name: string): string => name.normalize("NFC").trim().toLowerCase();

/** What is wrong with a name among the names already taken (null: fine); the entry with exceptId is the one being renamed. */
export function nameProblem(taken: readonly { id: string; name: string }[], text: string, exceptId: string | undefined): NameError | null {
  const name = normalizeName(text);
  if (name === "") return "empty";
  if (name.length > MAX_NAME_LENGTH) return "tooLong";
  if (/\p{Cc}/u.test(name)) return "control";
  const key = nameKey(name);
  return taken.some((t) => t.id !== exceptId && nameKey(t.name) === key) ? "duplicate" : null;
}

/**
 * What is wrong with a name for a step (null: fine). The names of the steps are unique, whatever their kind: the timeline would not say which one is
 * meant otherwise. A group's name counts too, so a name typed for a step is never the name of a strip next to it.
 */
export const stepNameError = (doc: HalfCubeDocument, text: string, exceptId?: string): NameError | null => nameProblem([...doc.timeline, ...groupsOf(doc)], text, exceptId);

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
