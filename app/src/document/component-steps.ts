// What the steps of the timeline have to do with the components: which components a step touches, and which bodies a step is there for. Moving bodies to
// another component takes the steps along that serve nothing else; deleting a component takes the steps outside that only worked for it. Apart from
// components.ts, because these answers come from the rules of the step kinds (kinds/derive.ts), which use components.ts themselves.
// Pure functions of the document, run in Node.
import { componentOfBody } from "./components.ts";
import { bodiesEndedBy, bodiesMadeBy, changedBodies, stepNeeds } from "./kinds/derive.ts";
import type { Feature, HalfCubeDocument } from "./types.ts";

type Doc = Pick<HalfCubeDocument, "components" | "timeline">;

/** The bodies a step works on: those it makes, changes or ends. Empty for a step that touches no body (a sketch, construction geometry). */
export const bodiesWorkedOn = (doc: Doc, step: Feature): Set<string> => new Set([...bodiesMadeBy(step, doc), ...changedBodies(step), ...bodiesEndedBy(step)]);

/** The components a step touches: the one it belongs to first, then those of the bodies it makes, changes or ends, each once. */
export function componentsOfStep(doc: Doc, step: Feature): string[] {
  const out = new Set([step.component]);
  for (const body of bodiesWorkedOn(doc, step)) {
    const component = componentOfBody(doc, body);
    if (component) out.add(component.id);
  }
  return [...out];
}

/**
 * The bodies every step is there for, by step id: for a step that works on bodies those, for any other (a sketch, construction geometry, a 3D curve) the
 * bodies of the steps that build on it, however far down. Empty for a step nothing builds on.
 */
export function servedBodies(doc: Doc): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>(doc.timeline.map((f) => [f.id, new Set(bodiesWorkedOn(doc, f))]));
  const bodiless = new Set(doc.timeline.filter((f) => out.get(f.id)!.size === 0).map((f) => f.id));
  // Backwards: a step only needs earlier ones, so what builds on a step is complete before the step itself is asked.
  for (const step of [...doc.timeline].reverse()) {
    const served = out.get(step.id)!;
    for (const needed of stepNeeds(step, doc)) if (bodiless.has(needed)) for (const body of served) out.get(needed)!.add(body);
  }
  return out;
}
