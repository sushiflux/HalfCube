// The operation choice of the extrude dialog ("new body | join") and the body a join goes into: which bodies may be offered, what a
// body is called, and why the current values cannot become a step (said in the words of the UI, with names, never ids). Pure.
import { bodiesBefore, laterUsesOfBody } from "../../document/extrude-input.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";

export interface BodyChoice {
  id: string;
  name: string;
}

/**
 * The bodies a join may go into: those made by the steps before this one (a new step: before the end of the timeline). featureId is
 * the step being edited, null for a new one.
 */
export function joinTargets(doc: Pick<HalfCubeDocument, "timeline" | "components">, featureId: string | null): BodyChoice[] {
  const names = new Map(doc.components.flatMap((c) => c.bodies).map((b) => [b.id, b.name] as const));
  return bodiesBefore(doc, featureId).map((id) => ({ id, name: names.get(id) ?? id }));
}

export interface InvalidInput {
  operation: "newBody" | "join";
  target: string | null;
  /** The editor's own reason (English), or null when the values can become a step. */
  invalid: string | null;
  featureId: string | null;
  mode: "create" | "edit";
}

/** Why OK is off, as the dialog says it: null when nothing is wrong. Falls back to the editor's own sentence for a reason it has no words for. */
export function invalidText(t: Translate, input: InvalidInput, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (input.invalid === null) return null;
  if (input.operation === "join" && !input.target) return t("main.extrude.invalidNoTarget");
  if (input.mode === "edit" && input.featureId && input.operation === "join") {
    const own = doc.timeline.find((f) => f.id === input.featureId);
    if (own?.type === "extrude" && own.operation === "newBody") {
      const users = laterUsesOfBody(doc, own.id, own.body);
      if (users.length > 0) {
        const bodyName = doc.components.flatMap((c) => c.bodies).find((b) => b.id === own.body)?.name ?? own.body;
        const stepNames = users.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ");
        return t("main.extrude.invalidInUse", { body: bodyName, steps: stepNames });
      }
    }
  }
  return input.invalid;
}

/**
 * Whether a face of this body may be the input of the step: the body must be made by a step before it (featureId null: a new step at the
 * end, after every step). A step cannot start from a face of the body it makes itself, nor from one a later step makes; the editor refuses
 * those values anyway, this lets the view say so at the click instead of leaving OK off with an English sentence.
 */
export function faceBodyOffered(doc: Pick<HalfCubeDocument, "timeline" | "components">, featureId: string | null, bodyId: string): boolean {
  return bodiesBefore(doc, featureId).includes(bodyId);
}

/**
 * Whether the preview of the open dialog hides the body it joins into: while a join onto an existing body is previewed, the engine
 * marks that whole body as preview, and the view draws previews translucent and never pickable. A click on that body then hits nothing,
 * so no other face of it can be chosen until the result is "new body" again (or the length is 0, which is not previewed).
 */
export function joinPreviewHidesTarget(
  state: { phase: "idle" | "pick" | "dialog"; operation: "newBody" | "join"; target: string | null },
  bodies: readonly { id: string; preview: boolean }[],
): boolean {
  return state.phase === "dialog" && state.operation === "join" && state.target !== null && bodies.some((b) => b.id === state.target && b.preview);
}
