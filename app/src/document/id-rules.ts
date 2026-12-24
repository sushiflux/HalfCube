// One id, one thing: the ids of components, occurrences, joints, animations and their moves, bodies, steps, materials and appearances are used once in the whole document, whatever they name. The engine refuses a
// document that uses one twice (it counts the elements of sketches in the same set), so the app says it at the same place and in the same words instead of leaving it
// to the first rebuild. The elements of a sketch are not checked here: they are numbered by the sketch editor, and hand-made sketches (tests, scripts) often
// number each sketch from 1, which only the engine's own check at the first rebuild turns down. Pure, tolerant of what the schema allows; for a document that matches it.
import type { HalfCubeDocument } from "./types.ts";

/** What an id belongs to; materials and appearances are checked against each other by materialsProblems already, so a collision of those two is reported there. */
type IdOwner = "component" | "occurrence" | "joint" | "animation" | "move" | "body" | "step" | "group" | "material" | "appearance";

/** A collision of two ids as a line for the list of problems. */
export const idCollisionText = (path: string, id: string, first: string): string => `${path} uses the id "${id}", which is already used elsewhere in the document (${first}).`;

/**
 * The places that use an id a second time. The first place to use an id is the one that is named as the other holder (the order of the engine's check: components,
 * occurrences, joints, animations with their moves, appearances, materials, bodies, steps); the collision of a material with an appearance is left to materialsProblems.
 */
export function idProblems(doc: HalfCubeDocument): string[] {
  const out: string[] = [];
  const seen = new Map<string, { path: string; owner: IdOwner }>();
  const claim = (id: string, path: string, owner: IdOwner): void => {
    const first = seen.get(id);
    if (first === undefined) {
      seen.set(id, { path, owner });
      return;
    }
    const listed = (kind: IdOwner): boolean => kind === "material" || kind === "appearance";
    if (!(listed(first.owner) && listed(owner))) out.push(idCollisionText(path, id, first.path));
  };
  doc.components.forEach((c, i) => claim(c.id, `document.components[${i}]`, "component"));
  (doc.occurrences ?? []).forEach((o, i) => claim(o.id, `document.occurrences[${i}]`, "occurrence"));
  (doc.joints ?? []).forEach((j, i) => claim(j.id, `document.joints[${i}]`, "joint"));
  (doc.animations ?? []).forEach((a, i) => {
    claim(a.id, `document.animations[${i}]`, "animation");
    a.moves.forEach((m, k) => claim(m.id, `document.animations[${i}].moves[${k}]`, "move"));
  });
  (doc.appearances ?? []).forEach((a, i) => claim(a.id, `document.appearances[${i}]`, "appearance"));
  (doc.materials ?? []).forEach((m, i) => claim(m.id, `document.materials[${i}]`, "material"));
  doc.components.forEach((c, ci) => c.bodies.forEach((b, bi) => claim(b.id, `document.components[${ci}].bodies[${bi}]`, "body")));
  doc.timeline.forEach((step, i) => claim(step.id, `document.timeline[${i}]`, "step"));
  (doc.stepGroups ?? []).forEach((g, i) => claim(g.id, `document.stepGroups[${i}]`, "group"));
  return out;
}
