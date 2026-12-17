// What a body-making step does with its result (the protocol's field group BodyOperation), as rules of the document layer; the twin of
// engine/src/features/body_operation.cpp (checkBodyOperation, bodyOperationNeeds).
//
//   newBody    the step makes the body `body`; nothing else changes
//   join       the result is fused into the body `body`, which an earlier step made (one target only)
//   cut        the result is removed from `body` and from every body of `moreTargets`
//   intersect  of `body` and of every body of `moreTargets` only what they have in common with the result is left
//
// No target is ended: only the combine step consumes bodies. Pure functions, run in Node.
import { bodiesOfStep } from "../components.ts";
import type { BodyOperationName, OperationFields, StepCheck } from "./types.ts";

/** The operations in the order dialogs list them. */
export const BODY_OPERATIONS: readonly BodyOperationName[] = ["newBody", "join", "cut", "intersect"];

/** How many target bodies an operation works on: none (newBody makes a body), exactly one (join), one or more (cut, intersect). */
export type TargetCount = "none" | "one" | "many";

export const operationTargetCount = (operation: BodyOperationName): TargetCount => (operation === "newBody" ? "none" : operation === "join" ? "one" : "many");

/** The bodies a join, cut or intersect works on: `body` first, then `moreTargets` in order. Empty for newBody (it makes `body`, no target). */
export function targetsOf(op: OperationFields): string[] {
  return op.operation === "newBody" ? [] : [op.body, ...(op.moreTargets ?? [])];
}

/** The fields of an operation for the chosen target bodies, in the order of the choice: the first is `body`, the others `moreTargets` (absent for one). */
export function splitTargets(ids: readonly string[]): { body: string; moreTargets?: string[] } {
  const [body = "", ...more] = ids;
  return more.length > 0 ? { body, moreTargets: more } : { body };
}

const VERB: Readonly<Record<Exclude<BodyOperationName, "newBody">, string>> = { join: "join to", cut: "cut", intersect: "intersect" };

/**
 * What is wrong with the operation of a step, one text per problem. A target must be made by an earlier step and named once;
 * `moreTargets` belongs to cut and intersect only. newBody: the body is listed as made by this step and made once (unless lenient: the
 * extrusion's check never asked); with `perCopy` every other body the components list as made by the step is made once too.
 */
export function operationProblems(op: OperationFields, check: StepCheck, step: string, opts: { lenient?: boolean; perCopy?: boolean } = {}): string[] {
  const out: string[] = [];
  const at = `${check.path}.body (${step})`;
  if (op.operation === "newBody") {
    if (op.moreTargets !== undefined) out.push(`${check.path}.moreTargets (${step}) is only allowed with cut and intersect, not with newBody.`);
    if (opts.lenient) return out;
    const creator = check.creatorOf(op.body);
    if (creator === undefined) out.push(`${at} names the body "${op.body}", which no component lists.`);
    else if (creator !== step) out.push(`${at}: the body "${op.body}" is listed as made by "${creator}".`);
    if (check.built.has(op.body)) out.push(`${at}: the body "${op.body}" is made twice.`);
    if (opts.perCopy) {
      for (const c of check.doc.components) {
        for (const b of c.bodies) {
          if (b.createdBy === step && b.id !== op.body && check.built.has(b.id)) out.push(`${check.path} (${step}): the body "${b.id}" is made twice.`);
        }
      }
    }
    return out;
  }
  if (op.operation === "join" && op.moreTargets !== undefined) {
    out.push(`${check.path}.moreTargets (${step}) is only allowed with cut and intersect; a join changes exactly one body.`);
  }
  const seen = new Set<string>();
  targetsOf(op).forEach((target, i) => {
    const field = i === 0 ? `${check.path}.body (${step})` : `${check.path}.moreTargets[${i - 1}] (${step})`;
    if (!check.built.has(target)) out.push(`${field} names the body "${target}" to ${VERB[op.operation as Exclude<BodyOperationName, "newBody">]}, which no earlier step of the timeline creates.`);
    if (seen.has(target)) out.push(`${field} names the body "${target}" twice as a target.`);
    seen.add(target);
  });
  return out;
}

/**
 * The bodies a newBody step makes: `body` when the components list it as made by the step, and with `perCopy` every other body they list as
 * made by it, in their order (bodiesOfStep). Empty for join, cut and intersect.
 */
export function bodiesMade(op: OperationFields, step: string, components: readonly { bodies: readonly { id: string; createdBy: string; place?: number | undefined }[] }[], perCopy: boolean): string[] {
  if (op.operation !== "newBody") return [];
  const listed = bodiesOfStep(components, step);
  const out = listed.some((b) => b.id === op.body) ? [op.body] : [];
  if (perCopy) for (const b of listed) if (b.id !== op.body) out.push(b.id);
  return out;
}
