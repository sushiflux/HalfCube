// The steps of the model that failed and concern what a drawing shows. The bodies are drawn as they are without such a step, so the sheet must not pass as complete.
// Pure functions.
import { bodiesEndedBy, bodiesMadeBy, changedBodies } from "../document/kinds/derive.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { ModelView } from "../model/editors.ts";
import type { FailedStep, ShownBody } from "./types.ts";

/**
 * In the order of the timeline. A step counts when it makes, changes or ends a shown body; a sketch or a construction step counts through the step that needs it,
 * which fails then as well.
 */
export function failedSteps(doc: HalfCubeDocument, model: Pick<ModelView, "steps">, bodies: readonly Pick<ShownBody, "body">[]): FailedStep[] {
  const failed = new Set(model.steps.filter((s) => s.state === "error" || s.state === "skipped").map((s) => s.featureId));
  if (failed.size === 0) return [];
  const shown = new Set(bodies.map((b) => b.body));
  return doc.timeline
    .filter((f) => failed.has(f.id) && [...changedBodies(f), ...bodiesMadeBy(f, doc), ...bodiesEndedBy(f)].some((body) => shown.has(body)))
    .map((f) => ({ step: f.id, name: f.name }));
}
