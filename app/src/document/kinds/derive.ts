// What the app asks about a step, derived from the rules of its kind (kinds/types.ts): the bodies it makes and works on, the steps it
// needs, the problems of the document check, the sign rule of a field. One statement per kind, so none of these can disagree with another.
// Pure functions, run in Node.
import type { Feature, HalfCubeDocument } from "../types.ts";
import { kindRules } from "./index.ts";
import { operationProblems, bodiesMade, targetsOf } from "./body-operation.ts";
import { listedBodiesOf, listedBodiesProblems } from "./parts.ts";
import { creatorLookup, refBodies, refNeeds, refProblems } from "./refs.ts";
import type { FieldSign, OperationFields, StepCheck, StepRef } from "./types.ts";

type Components = Pick<HalfCubeDocument, "components">;

/** Everything the step refers to (empty for a type no kind knows). */
export const stepRefs = (feature: Feature): readonly StepRef[] => kindRules(feature.type)?.refs(feature) ?? [];

/** What the step does with the body it makes, or undefined for a step that makes no body through the field group. */
export const operationOf = (feature: Feature): OperationFields | undefined => kindRules(feature.type)?.operation?.(feature);

/** Whether the step makes a body of its own (its operation is newBody); a step that only changes bodies, or none, does not. */
export const makesBody = (feature: Feature): boolean => operationOf(feature)?.operation === "newBody";

/**
 * The bodies the step makes, in the order of the components (the body it names first): those the components list as made by it. A step that
 * makes bodies no field names (the pieces of a split body, the copies of a move) makes every body the components list as created by it.
 */
export function bodiesMadeBy(feature: Feature, doc: Components): string[] {
  const rules = kindRules(feature.type);
  const op = rules?.operation?.(feature);
  if (op) return bodiesMade(op, feature.id, doc.components, rules?.bodiesPerCopy === true);
  return rules?.makesListedBodies?.(feature) === true ? listedBodiesOf(feature.id, doc.components) : [];
}

/** The bodies that end with the step (a combine's tools, the bodies of a remove): they exist before it and not after it. Empty for most steps. */
export const bodiesEndedBy = (feature: Feature): string[] => [...(kindRules(feature.type)?.endsBodies?.(feature) ?? [])];

/**
 * The bodies the step works on without making them: the body whose face it starts from, the body a part of which it refers to, the targets
 * of a join, cut or intersect. Each once, in the order the step states them; change: the step changes the body and does not only read it.
 */
export function bodiesUsedBy(feature: Feature): { body: string; change: boolean }[] {
  const used = new Map<string, boolean>(refBodies(stepRefs(feature)).map((b) => [b.body, b.change]));
  const op = operationOf(feature);
  if (op) for (const target of targetsOf(op)) used.set(target, true);
  return [...used].map(([body, change]) => ({ body, change }));
}

/** The bodies a step works on (read or changed), see bodiesUsedBy. */
export const usedBodies = (feature: Feature): string[] => bodiesUsedBy(feature).map((b) => b.body);

/** The bodies a step changes (a join, cut or intersect target, a body a hole is drilled into). */
export const changedBodies = (feature: Feature): string[] => bodiesUsedBy(feature).flatMap((b) => (b.change ? [b.body] : []));

/**
 * The earlier steps the step cannot exist without, as the engine's own list of needs: the sketch of a profile, the step that makes a body it
 * reads or changes, the step a part's name starts with, a construction step. Each once; ids may name steps that are not in the timeline.
 */
export function stepNeeds(feature: Feature, doc: Components): string[] {
  const creatorOf = creatorLookup(doc.components);
  const ids = refNeeds(stepRefs(feature), creatorOf);
  const op = operationOf(feature);
  if (op) for (const target of targetsOf(op)) ids.push(creatorOf(target));
  return [...new Set(ids.filter((id): id is string => id !== undefined && id !== ""))];
}

/**
 * What the document check holds against the step, one text per problem with its path: the rules of its own kind first (a step of the wrong
 * shape is named before its references), then its references, then its operation.
 */
export function stepProblemsOf(feature: Feature, check: StepCheck): string[] {
  const rules = kindRules(feature.type);
  if (!rules) return [];
  const out = [...(rules.problems?.(feature, check) ?? [])];
  out.push(...refProblems(rules.refs(feature), check, feature.id));
  const op = rules.operation?.(feature);
  if (op && !(op.operation === "newBody" && rules.makesNoBody?.(feature))) out.push(...operationProblems(op, check, feature.id, { lenient: rules.lenientNewBody === true, perCopy: rules.bodiesPerCopy === true }));
  if (rules.makesListedBodies?.(feature)) {
    // The bodies the steps before made: those the components list for them, and those a step names for itself (the engine counts both as created).
    const created = new Set(check.built);
    for (const earlier of check.earlier.values()) {
      const named = operationOf(earlier);
      if (named?.operation === "newBody") created.add(named.body);
    }
    out.push(...listedBodiesProblems(check, feature.id, created));
  }
  return out;
}

/**
 * The sign rule of a quantity or number of a step, by the path of keys from the step ("distance", ["thread", "pitch"]), or undefined. An entry
 * of a list is found under "*" in place of its position: ["sets", "1", "radius"] is the rule "sets.*.radius".
 */
export function fieldSign(type: string, path: readonly string[]): FieldSign | undefined {
  const signs = kindRules(type)?.fieldSigns;
  if (!signs) return undefined;
  const exact = path.join(".");
  if (Object.hasOwn(signs, exact)) return signs[exact];
  const generic = path.map((key) => (/^\d+$/.test(key) ? "*" : key)).join(".");
  return generic !== exact && Object.hasOwn(signs, generic) ? signs[generic] : undefined;
}
