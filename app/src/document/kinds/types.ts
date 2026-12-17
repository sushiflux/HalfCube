// What the document layer knows about one kind of timeline step: which bodies the step makes, which it works on, which earlier steps it
// cannot exist without, what the document check holds against it, and the rules of its numbers. A kind states this once, as data (`refs`,
// `operation`) plus the few rules of its own (`problems`); everything the app asks about a step is derived from that statement
// (kinds/derive.ts): the bodies a step uses, the steps it needs, the problems of a document. So the three can never disagree.
//
// The rules are the app's twin of the engine's own checks of a step (engine/src/features/kind_stub.cpp, body_operation.cpp, geom_ref.cpp):
// what the engine refuses as bad_document, the document check refuses with a path, so a file with such a step is refused when it is
// opened and an edit never sends it. Pure functions, run in Node (the end-to-end specs load the document layer without the bundler), so
// nothing here may import the register of steps/ or anything that collects modules with the bundler's glob.
import type { Feature, GeomRef, HalfCubeDocument, PlaneRef, ProfileRef } from "../types.ts";
import type { CountRange } from "../expressions.ts";
import type { BodyIdSource } from "./reconcile.ts";

/** What a field takes from a GeomRef: a plane, an axis, a point, or a curve (a path or a guide; sketch curves and body edges). */
export type GeomWant = "plane" | "axis" | "point" | "curve";

/**
 * What a field takes from a GeomRef, fixed (most fields) or worked out from the document when it is checked: a direction takes a plane (its
 * normal) or an axis, an align reference takes the kind its partner has (kinds/geom-ref.ts directionWant, alignWant).
 */
export type WantOf = GeomWant | ((check: StepCheck) => GeomWant);

/** What a quantity or number of a step must be besides a number: above 0, or any value but 0. A field not listed accepts any value. */
export type FieldSign = "positive" | "nonZero";

/** What a step does with the body it makes (the protocol's field group BodyOperation). */
export type BodyOperationName = "newBody" | "join" | "cut" | "intersect";

/**
 * The fields of the field group BodyOperation as a step has them: newBody makes the body `body`; join, cut and intersect change `body`
 * and, for cut and intersect, every body of `moreTargets`. The extrusion has only newBody and join until it takes the others.
 */
export interface OperationFields {
  readonly operation: BodyOperationName;
  readonly body: string;
  readonly moreTargets?: readonly string[] | undefined;
}

/**
 * One thing a step refers to, as data. `path` is where the reference sits in the step as the document check names it ("profile",
 * "axis", "faces[2]", "placement.points"), so every message of the check says exactly which field is wrong.
 */
export type StepRef =
  /** A closed region of an earlier sketch; `list` names the list it is one entry of, in which each region stands once (profileRefs). */
  | { readonly ref: "profile"; readonly path: string; readonly profile: ProfileRef; readonly list?: string }
  /** A plane, axis, point or curve (GeomRef) of the kind the field `want`s. */
  /** projected: a curve with the reserved "@" of projected geometry is taken for a curve (only a rib and a web read their curves from the solved sketch). */
  | { readonly ref: "geom"; readonly path: string; readonly geom: GeomRef; readonly want: WantOf; readonly projected?: true }
  /** The plane of a step that stands on a plane (a sketch, a primitive, a coil): an origin plane, a body face or a construction plane. */
  | { readonly ref: "plane"; readonly path: string; readonly plane: PlaneRef }
  /**
   * A body made by an earlier step, whole (no `part`) or by one of its faces, edges or vertices (`part`: the field that holds the persistent
   * name, and the name). change: the step changes the body (a hole drilled into it, a modelled thread) and not only reads it.
   */
  | { readonly ref: "body"; readonly path: string; readonly body: string; readonly part?: { readonly field: "face" | "edge" | "vertex"; readonly name: string }; readonly change?: true }
  /** The objects a pattern or a mirror copies: bodies, or earlier steps (their tool bodies). */
  | { readonly ref: "objects"; readonly path: string; readonly source: "bodies" | "steps"; readonly objects: readonly string[] }
  /** A list that needs at least `atLeast` entries (the regions of a revolution, the curves of a path). */
  | { readonly ref: "count"; readonly path: string; readonly count: number; readonly atLeast: number; readonly what: string };

/** Where a step stands in the timeline while the document check looks at it (steps/placement before it only). */
export interface StepCheck {
  readonly doc: Pick<HalfCubeDocument, "timeline" | "components">;
  /** "document.timeline[3]". */
  readonly path: string;
  /** The bodies that the steps before this one create. */
  readonly built: ReadonlySet<string>;
  /** The steps before this one by id. */
  readonly earlier: ReadonlyMap<string, Feature>;
  /** The step that the components list as creating a body; undefined when no component lists it. */
  creatorOf(body: string): string | undefined;
}

export interface KindRules<F extends Feature = Feature> {
  /** The protocol's type name of the step ("sketch", "extrude", "revolve"). */
  readonly type: F["type"];
  /** Everything the step refers to, in the order the document check reports it. */
  refs(feature: F): readonly StepRef[];
  /** What the step does with the body it makes; absent for a step that makes no body through the field group (a sketch, a hole, a rib). */
  operation?(feature: F): OperationFields;
  /** newBody makes one body per copy (a pattern, a mirror): every body the components list as created by the step, `body` first. */
  readonly bodiesPerCopy?: true;
  /**
   * The extrusion only: a newBody step is not checked against the components' list of bodies (that the body is listed as made by the step
   * and made once), as the document check never did for it. The engine refuses such a document all the same (bad_document).
   */
  readonly lenientNewBody?: true;
  /**
   * For a step whose number of bodies follows its values (bodiesPerCopy): called after expression values have settled (settleExpressions,
   * which the document store runs inside every commit) for each step of this kind whose values just changed, with the document that holds them.
   * `previous` is the step as the document's records of its bodies were made for (the step before its values changed), when the caller knows it:
   * a record stays with its copy, not with its position in the list.
   * Returns the document with the step's bodies brought in line with the values (new records through `newId`), or the same object when
   * nothing is to be done. It never throws and never refuses: a state it cannot repair is left to the document check, which names it.
   */
  reconcileBodies?(doc: HalfCubeDocument, feature: F, newId: BodyIdSource, previous?: Feature): HalfCubeDocument;
  /**
   * The step makes bodies that no field names: the further pieces of a split body, the copies of a move or an align. The components list them as
   * created by the step (every body they list with createdBy = the step), and for the document check they exist from the step on. Absent: the
   * step makes only the body of its operation (or none).
   */
  makesListedBodies?(feature: F): boolean;
  /**
   * The bodies that end with the step (they exist before it and not after it): the tools a combine consumes, the bodies a remove takes away.
   * The engine reports them as ModelResult.endedBodies; here they are known from the step alone, so a dialog does not offer a body that an
   * earlier step ended. A later step that still names one is a reference the engine finds lost at the rebuild, not a refusal of the document
   * (the document check, like the engine's, counts a body as created by the step that made it, ended or not).
   */
  endsBodies?(feature: F): readonly string[];
  /**
   * The sign rules of the step's quantities and numbers by path from the step ("distance", "thread.pitch"). A path through a list names each
   * entry by "*" instead of its position ("sets.*.radius").
   */
  readonly fieldSigns?: Readonly<Record<string, FieldSign>>;
  /**
   * Lengths in mm that are plain numbers and not quantities (a centre in plane coordinates), by path: they count for the model extent like
   * every length quantity of a step.
   */
  readonly plainLengths?: readonly string[];
  /**
   * The numbers of the step that are counts, by path ("count1"), with the range a formula may give: the result must be a whole number in it. The
   * range of a typed number may be narrower (the rules in `problems`).
   */
  readonly counts?: Readonly<Record<string, CountRange>>;
  /** newBody: the step makes no body with the values it has (a pattern whose formula gives a count of 1), so `body` names none now. */
  makesNoBody?(feature: F): boolean;
  /** Rules of the kind that its references cannot say (both of two fields, a value beside its option); one text per problem with its path. */
  problems?(feature: F, check: StepCheck): readonly string[];
}

/** Makes the rules of a kind; the type parameter checks its methods against the kind's feature type. */
export function defineKind<F extends Feature>(rules: KindRules<F>): KindRules {
  return rules;
}
