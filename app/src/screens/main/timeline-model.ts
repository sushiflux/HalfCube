// The timeline as a list of steps, built from the document and the step states of the last rebuild. A sketch is ONE step
// what is inside it (lines, circles, dimensions, constraints) is listed as its inner steps, in the order they were
// made. The document records them (sketch.steps), so a rectangle is one inner step, not four lines and four constraints.
import type { ShapeKind } from "../../document/index.ts";
import type { Dimension, Feature, HalfCubeDocument, SketchData } from "../../document/types.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { insertionIndex } from "../../model/doc-edit.ts";
import { glyphOfStep, stepFor } from "../../steps/registry.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";
import { stepLook, type StepLook } from "./timeline-edit-model.ts";
import type { StepState } from "./tree-model.ts";

// Kept here for the importers that read the timeline's words from this module.
export { constraintGlyph, sketchSubSteps } from "../../steps/sketch/sub-steps.ts";

export type SubStepKind = ShapeKind | "construction" | "dimension" | "reference" | "constraint";

export interface SubStep {
  /** The step id ("s5") or, for an element without a recorded step, the element id ("l6", "d12"). */
  id: string;
  kind: SubStepKind;
  glyph: GlyphName;
  label: string;
}

export interface TimelineStep {
  featureId: string;
  /** The step kind (the protocol's type name, see steps/registry.ts). */
  kind: Feature["type"];
  glyph: GlyphName;
  label: string;
  state: StepState | "unknown";
  /** Why the step failed (and which step to fix, when it is another one), or what its warning says; only on a failed step or a step with a warning. */
  reason?: string;
  /** Only sketches have inner steps. */
  subSteps: SubStep[];
  /** A step that is still being made in a dialog (not in the document yet): shown where it will go (at the rollback marker), marked as in progress. */
  draft?: boolean;
  /** Present for a step that is switched off or lies behind the rollback marker (and not for any other): how it is shown differently. */
  look?: StepLook;
}

export interface TimelineText {
  /** The bare kind words: for an element that has no numbered shape (documents from before the numbers). */
  line: string;
  construction: string;
  rectangle: string;
  circle: string;
  /** The name of a numbered shape, "Rechteck 1"; a construction line is named with that and its kind. */
  shape: (kind: ShapeKind, number: number) => string;
  constructionNamed: (name: string) => string;
  /** A dimension by its automatic name and value, "d3 · 40 mm" (a reference dimension has its value in brackets). */
  dimension: (d: Dimension) => string;
  /** A constraint with what it holds together, "Parallel: Rechteck 1, Linie 3". */
  constraint: (sketch: SketchData, kind: string, refs: readonly string[]) => string;
}

/** A step being made in its dialog: it is not in the document until OK, but the timeline already shows where it will go. */
export interface DraftStep {
  featureId: string;
  label: string;
  /** The kind of the step; an extrusion when absent (the only kind with a dialog so far). */
  type?: Feature["type"];
  /** The symbol, for a kind whose symbol depends on its values (a pattern by its layout); the kind's own symbol when absent. */
  glyph?: GlyphName;
}

/**
 * Whether two states of a step give the same timeline entry. Only what buildTimeline reads counts (of the problem: what stepLook
 * reads); what else a rebuild reports (times, cache) does not change the list. Extend this when buildTimeline reads more.
 */
const sameForTimeline = (a: StepStatus, b: StepStatus): boolean =>
  a.featureId === b.featureId && a.state === b.state && a.problem?.code === b.problem?.code && a.problem?.refs?.[0] === b.problem?.refs?.[0];

/** Gives back the list it gave last while the new one says the same for the timeline, so the steps are not built again for it. */
export function keepTimelineStatuses(): (steps: readonly StepStatus[]) => readonly StepStatus[] {
  let kept: readonly StepStatus[] | undefined;
  return (steps) => {
    if (kept && kept.length === steps.length && kept.every((k, i) => sameForTimeline(k, steps[i]!))) return kept;
    kept = steps;
    return steps;
  };
}

export function buildTimeline(doc: HalfCubeDocument, steps: readonly StepStatus[], text: TimelineText, draft?: DraftStep | null): TimelineStep[] {
  const stateOf = new Map(steps.map((s) => [s.featureId, s.state]));
  const statusOf = new Map(steps.map((s) => [s.featureId, s]));
  const built = doc.timeline.map((f): TimelineStep => {
    const state = stateOf.get(f.id) ?? "unknown";
    const kind = stepFor(f);
    const look = stepLook(doc, statusOf.get(f.id));
    return { featureId: f.id, kind: f.type, glyph: glyphOfStep(f), label: kind.label(f), state, subSteps: kind.subSteps?.(f, text) ?? [], ...(look ? { look } : {}) };
  });
  // A draft of a step that exists already (an extrusion being edited) is that step itself, not a second one.
  if (draft && !doc.timeline.some((f) => f.id === draft.featureId)) {
    const type = draft.type ?? "extrude";
    // A new step goes to the rollback marker, so that is where its draft is shown.
    built.splice(insertionIndex(doc), 0, { featureId: draft.featureId, kind: type, glyph: draft.glyph ?? stepFor({ type }).glyph, label: draft.label, state: "unknown", subSteps: [], draft: true });
  }
  return built;
}

/** Steps whose rebuild failed or warned, in timeline order. */
export function problemSteps(steps: readonly StepStatus[]): StepStatus[] {
  return steps.filter((s) => s.state === "error" || s.state === "warning");
}
