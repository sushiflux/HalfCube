// What the kinds share besides the references: parts of one body named once each, bodies named once each, the units
// of a length and an angle, the bodies a step makes beside its own. The twin of engine/src/features/modify_body.hpp (checkPartsOfOneBody,
// checkBodyList, createListedBodies, checkLength, checkAngle). Pure functions, run in Node.
import { bodiesOfStep } from "../components.ts";
import type { BodyEdgeRef, BodyFaceRef, Quantity } from "../types.ts";
import type { StepCheck } from "./types.ts";

/** One part of a body (a face or an edge) by its persistent name, whatever the protocol's field for the name is called. */
export interface NamedPart {
  readonly body: string;
  readonly name: string;
}

export const faceParts = (faces: readonly BodyFaceRef[]): NamedPart[] => faces.map((f) => ({ body: f.body, name: f.face }));
export const edgePart = (edge: BodyEdgeRef): NamedPart => ({ body: edge.body, name: edge.edge });
export const edgeParts = (edges: readonly BodyEdgeRef[]): NamedPart[] => edges.map(edgePart);

/**
 * What is wrong with a list of parts beyond what each reference states (that the body exists, that the name is not empty): all parts are of one
 * body (`sameBody`, else the body of the first entry) and each part is named once. `path` is the list's field ("faces", "sets[1].edges").
 */
export function partsOfOneBodyProblems(path: string, parts: readonly NamedPart[], check: StepCheck, step: string, sameBody?: string): string[] {
  const out: string[] = [];
  const body = sameBody !== undefined && sameBody !== "" ? sameBody : parts[0]?.body;
  const seen = new Set<string>();
  parts.forEach((p, i) => {
    const at = `${check.path}.${path}[${i}]`;
    if (body !== undefined && p.body !== body) out.push(`${at}.body (${step}) is "${p.body}", but the step changes body "${body}"; all its parts are of that body.`);
    const key = JSON.stringify([p.body, p.name]);
    if (seen.has(key)) out.push(`${at} (${step}) names "${p.name}" of body ${p.body} a second time; each part is named once.`);
    seen.add(key);
  });
  return out;
}

/** Each body of a list named once (a scale, a move, a remove, the tools of a combine). `path` is the list's field ("bodies", "objects"). */
export function distinctBodiesProblems(path: string, bodies: readonly string[], check: StepCheck, step: string): string[] {
  const out: string[] = [];
  bodies.forEach((b, i) => {
    if (bodies.indexOf(b) < i) out.push(`${check.path}.${path}[${i}] (${step}) names the body "${b}" a second time; each body is named once.`);
  });
  return out;
}

/** A length quantity needs the unit mm (the engine's lengthValue); how large it may be is the model limits' business, whether the step can use it the rebuild's. */
export function lengthUnitProblems(q: Quantity, field: string, check: StepCheck, step: string): string[] {
  return q.unit === "mm" ? [] : [`${check.path}.${field} (${step}) is a length and needs the unit mm, got ${q.unit}.`];
}

/** An angle quantity needs the unit deg (the engine's checkAngle). */
export function angleUnitProblems(q: Quantity, field: string, check: StepCheck, step: string): string[] {
  return q.unit === "deg" ? [] : [`${check.path}.${field} (${step}) is an angle and needs the unit deg, got ${q.unit}.`];
}

/**
 * The bodies the components list as created by the step (the further pieces of a split body, the copies of a move or an align) must not exist
 * yet: one that an earlier step made already (`created`: the bodies of the steps before, named or listed) is made twice. The engine's createListedBodies.
 */
export function listedBodiesProblems(check: StepCheck, step: string, created: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const c of check.doc.components) {
    for (const b of c.bodies) {
      if (b.createdBy === step && created.has(b.id)) out.push(`${check.path} (${step}): the body "${b.id}" is created twice.`);
    }
  }
  return out;
}

/** The ids of the bodies the components list as created by the step, in their order (bodiesOfStep). */
export function listedBodiesOf(step: string, components: readonly { bodies: readonly { id: string; createdBy: string; place?: number | undefined }[] }[]): string[] {
  return bodiesOfStep(components, step).map((b) => b.id);
}
