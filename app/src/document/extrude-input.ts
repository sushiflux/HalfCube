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
import type { BodyFaceRef, ExtrudeFeature, HalfCubeDocument, ProfileRef } from "./types.ts";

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
 * The default operation for an input, the one rule the extrude command starts from: a sketch region makes a new body; a face of
 * body B is joined to B (the extruded part grows out of that body, so it belongs to it).
 */
export function defaultExtrudeOperation(input: ExtrudeInput): ExtrudeDefault {
  return input.kind === "face" ? { operation: "join", target: input.face.body } : { operation: "newBody" };
}

/**
 * The bodies a step at this place may use as its face body or join target: those created by the steps before it, in timeline
 * order. featureId null (or a step that is not in the timeline): a new step at the end, after every step.
 */
export function bodiesBefore(doc: Pick<HalfCubeDocument, "timeline" | "components">, featureId: string | null): string[] {
  const creator = new Map<string, string>();
  for (const c of doc.components) for (const b of c.bodies) creator.set(b.id, b.createdBy);
  const out: string[] = [];
  for (const f of doc.timeline) {
    if (f.id === featureId) break;
    if (f.type === "extrude" && f.operation === "newBody" && creator.get(f.body) === f.id) out.push(f.body);
  }
  return out;
}

/**
 * The steps after featureId that use the body bodyId: an extrusion of one of its faces or a join into it, in timeline order. These
 * are the steps that lose their base when the step stops making that body.
 */
export function laterUsesOfBody(doc: Pick<HalfCubeDocument, "timeline">, featureId: string, bodyId: string): string[] {
  const at = doc.timeline.findIndex((f) => f.id === featureId);
  if (at < 0) return [];
  return doc.timeline
    .slice(at + 1)
    .filter((f) => f.type === "extrude" && (f.face?.body === bodyId || (f.operation === "join" && f.body === bodyId)))
    .map((f) => f.id);
}

/**
 * What is wrong with the extrusion steps of a document, one text per problem with its path (empty: every step has one input,
 * every sketch and every body it uses exists before it). Call it only for a document that matches the schema.
 */
export function extrusionProblems(doc: Pick<HalfCubeDocument, "timeline" | "components">): string[] {
  const out: string[] = [];
  const creator = new Map<string, string>();
  for (const c of doc.components) for (const b of c.bodies) creator.set(b.id, b.createdBy);
  // Bodies whose creating step lies before the step being checked.
  const builtBefore = new Set<string>();
  const sketchesBefore = new Set<string>();
  doc.timeline.forEach((feature, i) => {
    if (feature.type === "sketch") sketchesBefore.add(feature.id);
    if (feature.type !== "extrude") return;
    const path = `document.timeline[${i}]`;
    const hasProfile = feature.profile !== undefined;
    const hasFace = feature.face !== undefined;
    if (hasProfile === hasFace) {
      out.push(
        hasProfile
          ? `${path} (${feature.id}) has both profile and face; an extrusion starts from exactly one of them.`
          : `${path} (${feature.id}) has neither profile nor face; an extrusion needs a sketch region or a body face to start from.`,
      );
    }
    if (feature.profile && !sketchesBefore.has(feature.profile.sketch)) {
      out.push(`${path}.profile.sketch (${feature.id}) refers to "${feature.profile.sketch}", which is no sketch earlier in the timeline.`);
    }
    if (feature.face && !builtBefore.has(feature.face.body)) {
      out.push(`${path}.face.body (${feature.id}) names the body "${feature.face.body}", which no earlier step of the timeline creates.`);
    }
    if (feature.operation === "join") {
      if (!builtBefore.has(feature.body)) {
        out.push(`${path}.body (${feature.id}) names the body "${feature.body}" to join to, which no earlier step of the timeline creates.`);
      }
    } else if (creator.get(feature.body) === feature.id) {
      builtBefore.add(feature.body);
    }
  });
  return out;
}
