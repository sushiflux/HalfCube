// The target bodies of a step that joins, cuts or intersects: one body for a join, one or more for a cut and an intersect. The rules of what
// is chosen and what the choice becomes when the operation changes, as pure functions (tested in Node); the field is drawn by fields.tsx.
import { operationTargetCount, splitTargets } from "../../document/kinds/body-operation.ts";
import type { FeatureOperation, TargetOperation } from "./types.ts";

export type { TargetOperation };

export const isTargetOperation = (operation: FeatureOperation): operation is TargetOperation => operation !== "newBody";

/** Whether the operation takes several target bodies (cut, intersect) or exactly one (join). */
export const takesSeveralTargets = (operation: TargetOperation): boolean => operationTargetCount(operation) === "many";

/** The choice after a click on a body: a join takes that body alone; cut and intersect add it or take it out again, in the order of the choice. */
export function toggledTargets(operation: TargetOperation, chosen: readonly string[], body: string): string[] {
  if (!takesSeveralTargets(operation)) return [body];
  return chosen.includes(body) ? chosen.filter((b) => b !== body) : [...chosen, body];
}

/**
 * What the choice becomes when the operation changes: newBody has no target; a join keeps only the first; cut and intersect keep what is
 * chosen. A target that is not on offer any more (a body the new place of the step does not have) drops out.
 */
export function targetsForOperation(operation: FeatureOperation, chosen: readonly string[], offered: readonly string[]): string[] {
  if (!isTargetOperation(operation)) return [];
  const kept = chosen.filter((b) => offered.includes(b));
  return takesSeveralTargets(operation) ? kept : kept.slice(0, 1);
}

/** Whether the choice is enough for the operation: a join, cut or intersect needs at least one target. */
export const hasEnoughTargets = (operation: FeatureOperation, chosen: readonly string[]): boolean => !isTargetOperation(operation) || chosen.length > 0;

/** The fields of the step for the choice: the first body is `body`, the others `moreTargets` (absent for one). */
export const targetFieldsOf = splitTargets;
