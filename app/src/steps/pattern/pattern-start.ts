// How a pattern step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what
// they need from the model (its document, the engine side, the default names) as a host, so no model class holds pattern rules.
import { bodiesOfStep } from "../../document/components.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/defaults.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, PatternFeature } from "../../document/types.ts";
import { newStepBase, nextBodyNumber, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { PatternEditor, type PatternDraft } from "./pattern-editor.ts";
import { patternStep, type PatternLayout } from "./pattern-feature.ts";
import { PATTERN_FULL_SIZE } from "./pattern-form.ts";

export interface PatternHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of a new step ("Muster1") and of the bodies it may make ("Körper2"), translated by the caller. */
  names: { step(n: number): string; body(n: number): string };
}

/** The places of a new pattern along its first direction (the source's place included). */
export const PATTERN_DEFAULT_COUNT = 3;
/** The places along the second direction once one is chosen. */
export const PATTERN_DEFAULT_COUNT2 = 2;
/** A circular pattern starts evenly around a full turn. */
export const PATTERN_FULL_TURN = 360;

/** The host of a model: its store and its engine side (the model's official editor host), with the default names. */
export function hostOf(model: HalfCubeModel, names: PatternHost["names"]): PatternHost {
  const { store, sync } = editorHostOf(model, "a pattern step");
  return { store, sync, names };
}

/** A body record for the step; its default name counts on from the document's bodies and the records the step holds already. */
function bodyRecord(host: PatternHost, featureId: string, held: readonly Body[]): Body {
  const doc = host.store.getSnapshot();
  const n = nextBodyNumber({ components: [...doc.components, { id: "", name: "", bodies: [...held] }] });
  return { id: host.store.newId("b"), name: host.names.body(n), createdBy: featureId, visible: true };
}

/** The distance values a layout starts with: 10 mm apart in rows and along a path, evenly around a full turn about an axis. */
export function layoutStart(layout: PatternLayout): Pick<PatternDraft, "distribution" | "spacing1"> {
  return layout === "circular"
    ? { distribution: "extent", spacing1: { value: PATTERN_FULL_TURN, unit: "deg" } }
    : { distribution: "spacing", spacing1: { value: FEATURE_START_LENGTH_MM, unit: "mm" } };
}

/** The values of a new step: three places 10 mm apart in a row, as new bodies. */
export function defaultDraft(seed: Partial<Pick<PatternDraft, "source" | "objects" | "layout">> = {}): PatternDraft {
  const layout = seed.layout ?? "rectangular";
  return {
    source: seed.source ?? "bodies",
    objects: seed.objects ?? [],
    layout,
    direction1: null,
    direction2: null,
    axis: null,
    path: [],
    orientation: "identical",
    count1: { value: PATTERN_DEFAULT_COUNT },
    count2: { value: PATTERN_DEFAULT_COUNT2 },
    ...layoutStart(layout),
    spacing2: { value: FEATURE_START_LENGTH_MM, unit: "mm" },
    // Without a progression: the source's size everywhere, the distance at the end following the first, the source's distance from the axis.
    sizeStart: { value: PATTERN_FULL_SIZE },
    sizeEnd: { value: PATTERN_FULL_SIZE },
    spacingEnd: null,
    radiusStart: null,
    radiusEnd: null,
    skipped: [],
    choice: { operation: "newBody", targets: [] },
  };
}

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startPattern(host: PatternHost, draft: PatternDraft): PatternEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new PatternEditor(
    { store: host.store, sync: host.sync },
    { id, name: host.names.step(nextNumber(doc, "pattern")), rest: newStepBase(host.store), draft, bodies: [], makeBody: (held) => bodyRecord(host, id, held), editing: false },
  );
}

/** The draft an existing step stands for. */
export function draftOf(feature: PatternFeature): PatternDraft {
  const targets = feature.operation === "newBody" ? [] : [feature.body, ...(feature.moreTargets ?? [])];
  return {
    source: feature.source,
    objects: feature.objects,
    layout: feature.layout,
    direction1: feature.direction1 ?? null,
    direction2: feature.direction2 ?? null,
    axis: feature.axis ?? null,
    path: feature.path ?? [],
    orientation: feature.orientation ?? "identical",
    distribution: feature.distribution,
    // The counts keep their formulas: an edit in the dialog never unbinds a count from its parameter.
    count1: feature.count1,
    count2: feature.count2 ?? { value: PATTERN_DEFAULT_COUNT2 },
    spacing1: feature.spacing1,
    spacing2: feature.spacing2 ?? { value: FEATURE_START_LENGTH_MM, unit: "mm" },
    sizeStart: feature.sizeStart ?? { value: PATTERN_FULL_SIZE },
    sizeEnd: feature.sizeEnd ?? { value: PATTERN_FULL_SIZE },
    spacingEnd: feature.spacingEnd ?? null,
    radiusStart: feature.radiusStart ?? null,
    radiusEnd: feature.radiusEnd ?? null,
    skipped: feature.skipped ?? [],
    choice: { operation: feature.operation, targets },
  };
}

/** The editor of an existing step. */
export function editPattern(host: PatternHost, featureId: string): PatternEditor {
  const doc = host.store.getSnapshot();
  const feature = patternStep(doc, featureId);
  if (!feature) throw new Error(`The document has no pattern step "${featureId}".`);
  const own = bodiesOfStep(doc.components, featureId);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<PatternFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new PatternEditor(
    { store: host.store, sync: host.sync },
    { id: feature.id, name: feature.name, rest, draft: draftOf(feature), bodies: own, makeBody: (held) => bodyRecord(host, featureId, held), editing: true },
  );
}
