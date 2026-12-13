// Several changes of values applied together, as ONE undo step: what the parameter dialog queues while "Automatische Berechnung" is off and applies with "Berechnen".
// A change names a user parameter or a value of the model (a dimension of a sketch, a field of a step) and the text typed for it, exactly as the commands
// parameter.set and parameter.setModelValue take them; the rules are those two commands' (document/parameters.ts and document/model-values.ts).
//
// simulateChanges works out what the whole queue would do on a scratch copy of the document, and says which change fails: the dialog shows the values that would
// result, and marks a change that fails (it may be fine alone and wrong with the others, e.g. two formulas that would use each other). applyValueChanges is all or
// nothing: when one change fails, nothing is committed.
import { setModelValue, type ModelValueResult } from "../document/model-values.ts";
import { setParameterValue, type ParameterResult } from "../document/parameters.ts";
import { DocumentStore } from "../document/store.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { counterAdjusted, valueFailureMessage } from "./parameter-import.ts";

export interface ValueChange {
  /** "parameter": a user parameter (id "q3"); "model": a value of the model (the slot, "dimension:f1/d3"). */
  kind: "parameter" | "model";
  id: string;
  /** What the user typed: a number with a unit or a formula. */
  text: string;
}

/** Why one change failed: the failure of the command that makes it. */
export type ChangeFailure = Exclude<ParameterResult, { ok: true }> | Exclude<ModelValueResult, { ok: true }>;

export type ChangeResult = { ok: true; /** The change made a difference (the same text as before makes none). */ changed: boolean } | { ok: false; failure: ChangeFailure };

export interface Simulation {
  /** The document with every change that works (a failing one is left out). */
  doc: HalfCubeDocument;
  /** One result per change, in the order given. */
  results: ChangeResult[];
}

function applyOne(store: DocumentStore, change: ValueChange): ChangeResult {
  const before = store.getSnapshot();
  const r = change.kind === "parameter" ? setParameterValue(store, change.id, change.text) : setModelValue(store, change.id, change.text);
  return r.ok ? { ok: true, changed: store.getSnapshot() !== before } : { ok: false, failure: r };
}

/** The queue applied on a scratch copy, one change after the other; nothing real is touched. */
export function simulateChanges(doc: HalfCubeDocument, changes: readonly ValueChange[]): Simulation {
  const store = new DocumentStore(doc, { validate: false });
  const results = changes.map((change) => applyOne(store, change));
  return { doc: store.getSnapshot(), results };
}

export type ApplyResult =
  | { ok: true; /** How many changes made a difference (the same text as before is none). */ changed: number }
  | { ok: false; failures: { index: number; failure: ChangeFailure }[] };

/** Applies the changes together: one commit, so one undo step. When any change fails nothing is committed and the failures are returned. */
export function applyValueChanges(store: DocumentStore, changes: readonly ValueChange[]): ApplyResult {
  const base = counterAdjusted(store);
  const sim = simulateChanges(base, changes);
  const failures = sim.results.flatMap((r, index) => (r.ok ? [] : [{ index, failure: r.failure }]));
  if (failures.length > 0) return { ok: false, failures };
  const changed = sim.results.filter((r) => r.ok && r.changed).length;
  if (changed > 0) store.commit(sim.doc);
  return { ok: true, changed };
}

/** What is wrong with a failed change, in English, for the answers of commands. */
export function changeFailureMessage(change: ValueChange, failure: ChangeFailure): string {
  if (failure.field === "id") return `The document has no ${change.kind === "parameter" ? "parameter" : "model value"} "${failure.id}".`;
  if (failure.field === "name") return `The name "${failure.name}" cannot be used (${failure.error}).`;
  return `The value "${failure.text}" of "${change.id}": ${valueFailureMessage(failure)}.`;
}
