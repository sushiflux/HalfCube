// What an extrusion starts from and what it does with its result. An extrusion step (ExtrudeFeature) has exactly one input: a
// closed region of a sketch (`profile`) or a planar face of a body (`face`). Both are optional fields in the stored format, because
// face inputs came later: every older document has `profile`, and an older program refuses a document with `face` (its schema has
// no such field), which is the intended reaction to a newer file. The JSON Schema cannot say "exactly one of", so it is a rule here,
// like the rules of views.ts and start-view.ts; the engine checks the same and answers bad_document.
//
// operation "newBody" makes the body named by `body` (created by this step); "join" fuses the extruded part into the body named by
// `body`, which an earlier step must have created. A face input names a body that an earlier step created as well: the face is
// looked up on that body as it is just before this step. A sketch region names a sketch step earlier in the timeline. Pure
// functions, tested in Node.
import { componentOfBody, ROOT_COMPONENT } from "./components.ts";
import { occurrencesOf, spacesOf } from "./occurrences.ts";
import { bodiesEndedBy, bodiesMadeBy, stepNeeds, usedBodies } from "./kinds/derive.ts";
import { planeBody } from "./kinds/plane-ref.ts";
import { stepProblems } from "./step-problems.ts";
import type { BodyFaceRef, ExtrudeFeature, Feature, HalfCubeDocument, ProfileRef } from "./types.ts";

/** The input of an extrusion, told apart; null for a step that has neither or both (a document that fails extrusionProblems). */
export type ExtrudeInput = { kind: "profile"; profile: ProfileRef } | { kind: "face"; face: BodyFaceRef };

export function extrudeInputOf(feature: Pick<ExtrudeFeature, "profile" | "face">): ExtrudeInput | null {
  const { profile, face } = feature;
  if (profile && !face) return { kind: "profile", profile };
  if (face && !profile) return { kind: "face", face };
  return null;
}

export type ExtrudeOperation = ExtrudeFeature["operation"];

/** What an extrusion does with its result when the user has not chosen: a new body, or a join with the body named by target. */
export type ExtrudeDefault = { operation: "newBody" } | { operation: "join"; target: string };

/**
 * The default operation for an input, the one rule the extrude command starts from: a face of body B is joined to B (the extruded
 * part grows out of that body, so it belongs to it), and so is a region of a sketch that lies on a face of B; a region of a sketch on
 * an origin plane makes a new body. doc: where the sketch of a region is looked up (without it, or for a sketch it does not have, a
 * region makes a new body).
 */
export function defaultExtrudeOperation(input: ExtrudeInput, doc?: Pick<HalfCubeDocument, "timeline">): ExtrudeDefault {
  if (input.kind === "face") return { operation: "join", target: input.face.body };
  const body = doc ? sketchFaceBody(doc, input.profile.sketch) : null;
  return body !== null ? { operation: "join", target: body } : { operation: "newBody" };
}

/** The body whose face the sketch step lies on, or null (an origin plane, or no such sketch). */
export function sketchFaceBody(doc: Pick<HalfCubeDocument, "timeline">, sketchId: string): string | null {
  const f = doc.timeline.find((x) => x.id === sketchId);
  return f?.type === "sketch" ? planeBody(f.plane) : null;
}

type PlaceDoc = Pick<HalfCubeDocument, "timeline" | "components" | "occurrences" | "rollbackBefore">;

/**
 * The steps before the place of featureId, each with the bodies it makes and the bodies it ends. featureId null (or a step that is not in
 * the timeline): a new step, which goes at the rollback marker (after every step when the document has none), so the steps behind the marker
 * do not count: they are not built and come after the new step.
 *
 * A step the engine does not build ends nothing: one that is switched off, or that needs a step that is not built (it would fail with
 * upstream_suppressed). Its tools or bodies stay in the model, so they stay offered. A step that fails to build ends nothing in the engine
 * either, but that is known only from the engine's answer, not from the document, so it is not counted here.
 */
function stepsBefore(doc: PlaceDoc, featureId: string | null): { step: Feature; made: string[]; ended: string[] }[] {
  const isNew = featureId === null || !doc.timeline.some((f) => f.id === featureId);
  const stopAt = isNew ? doc.rollbackBefore : featureId;
  const notBuilt = new Set<string>();
  const out: { step: Feature; made: string[]; ended: string[] }[] = [];
  for (const f of doc.timeline) {
    if (f.id === stopAt) break;
    // The needs are looked up only once a step is switched off: most documents have none, and the lookup walks every body.
    if (f.suppressed === true || (notBuilt.size > 0 && stepNeeds(f, doc).some((id) => notBuilt.has(id)))) notBuilt.add(f.id);
    out.push({ step: f, made: bodiesMadeBy(f, doc), ended: notBuilt.has(f.id) ? [] : bodiesEndedBy(f) });
  }
  return out;
}

/**
 * The bodies a step at this place may use as its face body, join target or tool body: those created by the steps before it, in timeline
 * order, without those a step before it ended (a combine's tools, the bodies of a remove) while that step is built (see stepsBefore), and
 * without mesh bodies: they are triangles without exact faces, and no step can work on them.
 *
 * Only bodies in the same space as the step (occurrences.ts): a step never works with what lies in the coordinates of another one. `newIn` is the component a
 * step that is not in the document yet goes to (the active one of the store); null: the top component.
 */
export function bodiesBefore(doc: PlaceDoc, featureId: string | null, newIn: string | null): string[] {
  let out: string[] = [];
  for (const { step, made, ended } of stepsBefore(doc, featureId)) {
    if (step.type !== "meshImport") out.push(...made);
    if (ended.length > 0) out = out.filter((body) => !ended.includes(body));
  }
  if (occurrencesOf(doc).length === 0) return out;
  const spaces = spacesOf(doc);
  const spaceAround = (component: string | null | undefined): string => spaces.get(component ?? ROOT_COMPONENT) ?? ROOT_COMPONENT;
  const own = spaceAround(doc.timeline.find((f) => f.id === featureId)?.component ?? newIn);
  return out.filter((body) => spaceAround(componentOfBody(doc, body)?.id) === own);
}

/** The step before the place of featureId that ended the body, or undefined (never ended, or only by a step that is not built). */
export function endedBeforeStep(doc: PlaceDoc, featureId: string | null, body: string): string | undefined {
  return stepsBefore(doc, featureId).find((s) => s.ended.includes(body))?.step.id;
}

/**
 * The steps after featureId that use the body bodyId (read it or change it: an extrusion of one of its faces, a join, cut or intersect into
 * it, a sketch on one of its faces, a hole drilled into it, a pattern of it), in timeline order. These are the steps that lose their base
 * when the step stops making that body.
 */
export function laterUsesOfBody(doc: Pick<HalfCubeDocument, "timeline">, featureId: string, bodyId: string): string[] {
  const at = doc.timeline.findIndex((f) => f.id === featureId);
  if (at < 0) return [];
  return doc.timeline
    .slice(at + 1)
    .filter((f) => usedBodies(f).includes(bodyId))
    .map((f) => f.id);
}

/**
 * What is wrong with the extrusion steps of a document, one text per problem with its path (empty: every step has one input,
 * every sketch and every body it uses exists before it). Call it only for a document that matches the schema.
 */
export function extrusionProblems(doc: Pick<HalfCubeDocument, "timeline" | "components">): string[] {
  return stepProblems(doc, "extrude");
}
