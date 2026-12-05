// Why an analysis entry shows nothing for a body: the body is not built. Its step is switched off (suppressed), lies behind the rollback
// marker, or failed, and the engine has no mesh for it, so there is nothing to colour or to put a comb on. Pure functions of the document and
// the engine's last answer (no React): analysis-content.ts fills EntryStatus.unbuilt with them, AnalysisProperties.tsx words it.
//
// Only a state the engine names counts: a body that is missing from the answer while its step is fine (the answer is still on its way) is not
// "not built", it is loading, and the entry says nothing about it.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import type { ModelView } from "../../model/index.ts";

export type UnbuiltReason = "suppressed" | "rolledBack" | "failed";

/** One body of an entry's target that has no mesh, with the step that makes it and why that step builds nothing. */
export interface UnbuiltBody {
  body: string;
  /** The step that makes the body. */
  step: string;
  reason: UnbuiltReason;
}

export interface Unbuilt {
  /** In the order the target names them. */
  bodies: UnbuiltBody[];
  /** The reason when it is the same for all of them, "mixed" when it is not. */
  reason: UnbuiltReason | "mixed";
}

/** The reason a step builds nothing, from its state in the engine's answer; null for a step that is built (or whose state says nothing about it). */
export function unbuiltReasonOf(state: StepStatus["state"] | undefined): UnbuiltReason | null {
  switch (state) {
    case "suppressed":
      return "suppressed";
    case "rolledBack":
      return "rolledBack";
    // "skipped" is a step that was left out because a step it needs failed.
    case "error":
    case "skipped":
      return "failed";
    case "ok":
    case "warning":
    case undefined:
      return null;
  }
}

/**
 * The bodies among `bodyIds` that are not built and why, or null when every one of them is built or not known to be unbuilt. A body counts as
 * built when the answer has it as a committed body (a preview of a dialog is no body of the document). Ids the document does not have are
 * left to the entry's gaps.
 */
export function unbuiltBodies(doc: Pick<HalfCubeDocument, "components">, view: Pick<ModelView, "bodies" | "steps">, bodyIds: readonly string[]): Unbuilt | null {
  const made = new Map(doc.components.flatMap((c) => c.bodies).map((b) => [b.id, b.createdBy] as const));
  const bodies: UnbuiltBody[] = [];
  for (const id of new Set(bodyIds)) {
    if (view.bodies.some((b) => b.id === id && !b.preview)) continue;
    const step = made.get(id);
    if (step === undefined) continue;
    const reason = unbuiltReasonOf(view.steps.find((s) => s.featureId === step)?.state);
    if (reason !== null) bodies.push({ body: id, step, reason });
  }
  if (bodies.length === 0) return null;
  const first = bodies[0]!.reason;
  return { bodies, reason: bodies.every((b) => b.reason === first) ? first : "mixed" };
}

/** The catalogue keys of the sentences (main.analysis.hint.<key>): one body names itself and its step, several only count. */
export type UnbuiltHintKey =
  | "unbuiltSuppressed"
  | "unbuiltRolledBack"
  | "unbuiltFailed"
  | "unbuiltManySuppressed"
  | "unbuiltManyRolledBack"
  | "unbuiltManyFailed"
  | "unbuiltMixed";

export interface UnbuiltHint {
  key: UnbuiltHintKey;
  /** body and step (one body), or count (several); the names are the ones the user knows, never ids. */
  params: { body: string; step: string } | { count: number };
}

/** The sentence for a group of bodies that are not built: exactly the case that applies, or the general one when the cases differ. */
export function unbuiltHint(unbuilt: Unbuilt, names: { body: (id: string) => string; step: (id: string) => string }): UnbuiltHint {
  const count = unbuilt.bodies.length;
  if (unbuilt.reason === "mixed") return { key: "unbuiltMixed", params: { count } };
  if (count === 1) {
    const only = unbuilt.bodies[0]!;
    const key = unbuilt.reason === "suppressed" ? "unbuiltSuppressed" : unbuilt.reason === "rolledBack" ? "unbuiltRolledBack" : "unbuiltFailed";
    return { key, params: { body: names.body(only.body), step: names.step(only.step) } };
  }
  return { key: unbuilt.reason === "suppressed" ? "unbuiltManySuppressed" : unbuilt.reason === "rolledBack" ? "unbuiltManyRolledBack" : "unbuiltManyFailed", params: { count } };
}
