// The state of the sketch as the palette tells it: a word, the line pattern of that state and a short explanation. Derived
// from the solved view only; the engine decides what "fully determined" means.
import { curveElements } from "../../document/sketch-elements.ts";
import type { DocumentSettings } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { distinctNames, type SketchView } from "../../model/index.ts";
import { describeElement, knowsConstraint } from "./describe.ts";

export type StatusKind = "none" | "draw" | "under" | "full" | "over" | "failed";

export interface SketchStatus {
  kind: StatusKind;
  /** Degrees of freedom to show next to the word (under-defined and fully defined sketches only). */
  dof: number | null;
}

/** drawing: a tool has begun an element but nothing is in the sketch yet. */
export function sketchStatus(view: SketchView, drawing: boolean): SketchStatus {
  if (view.status === "conflicting" || view.status === "redundant") return { kind: "over", dof: null };
  if (view.status === "failed") return { kind: "failed", dof: null };
  const empty = view.points.length === 0 && curveElements(view).length === 0;
  if (empty) return { kind: drawing ? "draw" : "none", dof: null };
  // A count of zero or below with nothing conflicting or redundant is a fully determined sketch: the engine clamps a negative count itself, and
  // this guard keeps a stray -1 from ever being shown as "under-defined -1".
  if (view.dof <= 0) return { kind: "full", dof: 0 };
  return { kind: "under", dof: view.dof };
}

/**
 * The constraints and dimensions the solver reports as partly redundant (a part of what they say is fixed already; the sketch is still solved),
 * first the constraints, then the dimensions, each group in the order of the sketch (not one mixed order of both). Only for a solved sketch: a
 * refused one has the bigger message.
 */
export function partlyFixedIds(view: SketchView): string[] {
  if (view.status !== "solved") return [];
  return [...view.constraints, ...view.dimensions].filter((c) => c.state === "partiallyRedundant").map((c) => c.id);
}

/** The palette line for partly redundant constraints, or null when there are none. */
export function partlyFixedHint(t: Translate, view: SketchView, decimalComma: boolean, settings?: DocumentSettings): string | null {
  const ids = partlyFixedIds(view);
  if (ids.length === 0) return null;
  return t("sketch.status.partialHint", { list: ids.map((id) => describeElement(t, view, id, decimalComma, settings)).join("; ") });
}

/** One entry of the note for a kept constraint that the sketch fixes already: the words, and the ids it stands for (equal words come once, with their number). */
export interface ExplainedEntry {
  label: string;
  ids: string[];
}

/**
 * The constraints and dimensions that already fix what the last edit added (SessionState.explained) in the words of the sketch, in the order of
 * the engine. Ids the sketch no longer knows are left out; equal words are one entry with their number ("Fixiert: Linie 1 (2×)"), so no name is
 * shown twice and a click on it takes all of them.
 */
export function explainedEntries(t: Translate, view: SketchView, ids: readonly string[], decimalComma: boolean, settings?: DocumentSettings): ExplainedEntry[] {
  const known = ids.filter((id) => knowsConstraint(view, id));
  const names = known.map((id) => describeElement(t, view, id, decimalComma, settings));
  const labels = distinctNames(t, names);
  const groups = [...new Set(names)];
  return groups.map((name, i) => ({ label: labels[i]!, ids: known.filter((_, k) => names[k] === name) }));
}

/** The status kinds in the order the palette reserves room for their texts. */
export const statusKinds: readonly StatusKind[] = ["none", "draw", "under", "full", "over", "failed"];
