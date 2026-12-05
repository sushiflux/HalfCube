// The pattern step as a document value: made from the dialog's values, and put into a document together with the body records it makes (one
// per copy with newBody). Small immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no React.
import { splitTargets } from "../../document/kinds/body-operation.ts";
import { livePatternSkips, patternCopies } from "../../document/kinds/pattern.ts";
import { replaceStepBodies } from "../../document/kinds/reconcile.ts";
import type { Body, GeomRef, HalfCubeDocument, PatternFeature, Quantity, Scalar } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";

export type PatternLayout = PatternFeature["layout"];
export type PatternSource = PatternFeature["source"];
export type PatternDistribution = PatternFeature["distribution"];
export type PatternOrientation = NonNullable<PatternFeature["orientation"]>;
/** A place of the layout (index1, index2), as the step stores the places it leaves out. */
export type PatternPlace = NonNullable<PatternFeature["skipped"]>[number];

/** What the step does with its copies: the protocol's field group BodyOperation as the dialog holds it. */
export interface OperationChoice {
  operation: PatternFeature["operation"];
  /** The target bodies of a join, cut or intersect, first one first; empty for newBody. */
  targets: readonly string[];
}

/** Everything a pattern step is made from (the references of the layout that is not chosen are not stored). */
export interface PatternValues {
  id: string;
  name: string;
  source: PatternSource;
  objects: readonly string[];
  layout: PatternLayout;
  direction1: GeomRef | null;
  direction2: GeomRef | null;
  axis: GeomRef | null;
  path: readonly GeomRef[];
  orientation: PatternOrientation;
  distribution: PatternDistribution;
  count1: Scalar;
  count2: Scalar | null;
  spacing1: Quantity;
  spacing2: Quantity | null;
  /** The progression (rows and around an axis): the sizes in percent at the first and at the last place of the first direction. */
  sizeStart: Scalar;
  sizeEnd: Scalar;
  /** Rows spaced from place to place: the distance from the next-to-last place to the last; null: spacing1 between all places. */
  spacingEnd: Quantity | null;
  /** Around an axis: the distance of the centre from the axis at the first and the last place; null: the original's own (start), the start's (end). */
  radiusStart: Quantity | null;
  radiusEnd: Quantity | null;
  skipped: readonly PatternPlace[];
  /** newBody: the ids of the bodies the copies become, in the order of the copies (only the first `copies` are used). */
  bodyIds: readonly string[];
  choice: OperationChoice;
}

/**
 * The step for these values. A layout stores only its own references and values (the protocol refuses the others): rectangular its directions
 * (the second with its count and spacing), circular its axis, path its curves and the orientation (only when it is not "identical"). The progression
 * is stored only where it changes something: a size other than 100 % (or one given by a formula), a distance at the end in rows spaced from
 * place to place, a radius around an axis.
 */
export function patternFeature(v: PatternValues, rest: Partial<PatternFeature> = {}): PatternFeature {
  const operation =
    v.choice.operation === "newBody" ? { operation: "newBody" as const, body: v.bodyIds[0] ?? "" } : { operation: v.choice.operation, ...splitTargets(v.choice.targets) };
  const second = v.layout === "rectangular" && v.direction2 && v.count2 && v.spacing2 ? { direction2: v.direction2, count2: v.count2, spacing2: v.spacing2 } : {};
  const grows = v.layout === "rectangular" || v.layout === "circular";
  const size = (s: Scalar) => grows && (s.value !== 100 || s.expression !== undefined);
  const progression = {
    ...(size(v.sizeStart) ? { sizeStart: v.sizeStart } : {}),
    ...(size(v.sizeEnd) ? { sizeEnd: v.sizeEnd } : {}),
    ...(v.layout === "rectangular" && v.distribution === "spacing" && v.spacingEnd ? { spacingEnd: v.spacingEnd } : {}),
    ...(v.layout === "circular" && v.radiusStart ? { radiusStart: v.radiusStart } : {}),
    ...(v.layout === "circular" && v.radiusEnd ? { radiusEnd: v.radiusEnd } : {}),
  };
  // Places left out that the layout no longer has are dropped (a smaller count, a second direction removed), by the same rule as a parameter
  // that changes a count (kinds/pattern.ts).
  const skipped = livePatternSkips({ count1: v.count1, ...second, skipped: [...v.skipped] });
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "pattern",
    name: v.name,
    source: v.source,
    objects: [...v.objects],
    layout: v.layout,
    ...(v.layout === "rectangular" && v.direction1 ? { direction1: v.direction1 } : {}),
    ...second,
    ...(v.layout === "circular" && v.axis ? { axis: v.axis } : {}),
    ...(v.layout === "path" ? { path: [...v.path] } : {}),
    count1: v.count1,
    distribution: v.distribution,
    spacing1: v.spacing1,
    ...progression,
    ...(v.layout === "path" && v.orientation !== "identical" ? { orientation: v.orientation } : {}),
    ...(skipped.length > 0 ? { skipped: skipped.map((p) => ({ index1: p.index1, ...(p.index2 ? { index2: p.index2 } : {}) })) } : {}),
    ...operation,
  };
}

export function patternStep(doc: HalfCubeDocument, id: string): PatternFeature | undefined {
  const f = findFeature(doc, id);
  return f && f.type === "pattern" ? f : undefined;
}

/** The number of new bodies a newBody step makes (one per copy of each object); 0 for the other operations. */
export function bodiesNeeded(feature: PatternFeature): number {
  return feature.operation === "newBody" ? Math.max(0, patternCopies(feature)) : 0;
}

/**
 * The document with this step: replaced in place when the timeline has it, appended otherwise. The bodies the step makes are exactly `made`, in
 * that order (the engine gives the k-th copy, in the order of patternCopyKeys, the k-th body; the editor hands each copy the record of its key):
 * records the document lists already keep their names, visibility and transparency, and bodies this step made before that are no longer made
 * leave the document with the analysis references to them. Steps after it that still use such a body are not touched; the editor refuses the
 * change before it comes to that (bodyInUse).
 */
export function withPattern(doc: HalfCubeDocument, feature: PatternFeature, made: readonly Body[]): HalfCubeDocument {
  const placed = patternStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
  const needed = bodiesNeeded(feature);
  if (made.length !== needed) throw new Error(`The step "${feature.id}" makes ${needed} bodies but was given ${made.length} body records.`);
  for (const b of made) if (b.createdBy !== feature.id) throw new Error(`The body record "${b.id}" is not made by the step "${feature.id}".`);
  if (feature.operation === "newBody" && needed > 0 && made[0]?.id !== feature.body) throw new Error(`The step "${feature.id}" names "${feature.body}" as its first body, not "${made[0]?.id}".`);
  // The run of this step's bodies is replaced where it stood (in the root component when it had none).
  return replaceStepBodies(placed, feature.id, made, ROOT_COMPONENT);
}
