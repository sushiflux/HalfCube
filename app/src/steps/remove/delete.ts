// What "Löschen" does with the bodies that are chosen, decided from the document alone. A body goes with the step that made it, and
// with every step that builds on it (timeline.delete / model/timeline-edit.ts planDelete says which). That is right while the step made only the
// chosen bodies. A step that made several bodies (a split, a pattern) would take the others with it, which the user did not ask for: there the
// tool offers "Entfernen" instead, which takes only the chosen bodies out of the result. The same holds for a step that builds on a chosen body and
// makes bodies that no field names (the further pieces of a split, the copies of a move): the first piece of a split keeps the id and the maker of
// the body that was split, so only the split behind it shows that the other pieces would go too. Pure functions, tested in Node.
import { kindRules } from "../../document/kinds/index.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { dependentsOf } from "../../model/timeline-edit.ts";

export type BodyDeletePlan =
  /** Nothing is chosen. */
  | { kind: "none" }
  /** A chosen id is no body of the document. */
  | { kind: "unknown"; body: string }
  /** Every step that made a chosen body made only chosen bodies: these steps go, with what depends on them. */
  | { kind: "delete"; bodies: string[]; steps: string[] }
  /**
   * `step` made the bodies `stepBodies`, not all of them chosen: Löschen would take the others too. The step is the maker of a chosen body, or a
   * step that builds on a chosen body and makes pieces or copies of its own.
   */
  | { kind: "several"; bodies: string[]; step: string; stepBodies: string[] };

/** The plan for the chosen bodies (duplicates dropped, the order of the choice kept). */
export function planBodyDelete(doc: HalfCubeDocument, chosen: readonly string[]): BodyDeletePlan {
  const bodies = [...new Set(chosen)];
  if (bodies.length === 0) return { kind: "none" };
  const all = doc.components.flatMap((c) => c.bodies);
  const steps: string[] = [];
  for (const id of bodies) {
    const body = all.find((b) => b.id === id);
    if (!body) return { kind: "unknown", body: id };
    if (!steps.includes(body.createdBy)) steps.push(body.createdBy);
  }
  for (const step of steps) {
    const stepBodies = all.filter((b) => b.createdBy === step).map((b) => b.id);
    if (stepBodies.some((id) => !bodies.includes(id))) return { kind: "several", bodies, step, stepBodies };
  }
  // The steps that go with them because they build on them: one that makes bodies no field names takes its other bodies along.
  const goes = new Set(steps);
  const dependents = new Set(steps.flatMap((step) => dependentsOf(doc, step)));
  for (const feature of doc.timeline) {
    if (goes.has(feature.id) || !dependents.has(feature.id) || kindRules(feature.type)?.makesListedBodies?.(feature) !== true) continue;
    const stepBodies = all.filter((b) => b.createdBy === feature.id).map((b) => b.id);
    if (stepBodies.some((id) => !bodies.includes(id))) return { kind: "several", bodies, step: feature.id, stepBodies };
  }
  return { kind: "delete", bodies, steps };
}
