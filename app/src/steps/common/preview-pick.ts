// Picking on the preview of a step. While its dialog is open the body in the view is the result of the values so far, and it stands in the place of the body
// the user wants to choose further faces and edges of. What the step leaves alone keeps its persistent name, so a click on such a face or edge names the
// same thing of the body before the step. What the step or a later one made is not there before the step and cannot be chosen. Pure functions, run in Node;
// use-preview-pick.ts is the part for the dialogs.
import type { Feature } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import type { EntityRef } from "../../viewport/types.ts";

/** Why a face or an edge of the shown body is none of the body before the step. */
export type PreviewRefusal = "madeByStep" | "madeLater";

/** What the decision needs: the step of the dialog (null: none yet) and the timeline it stands in (or will be added to). */
export interface PreviewPickContext {
  featureId: string | null;
  timeline: readonly Pick<Feature, "id">[];
}

/** The steps a persistent name carries: the one it starts with, and those of the names it joins ("f2:side:l1|f5:end"). */
const stepsOfName = (name: string): string[] => name.split("|").map((part) => part.split(/[:#]/, 1)[0] ?? part);

/** Whether a name is one of the body before the step, or why not. */
export function refusalOfName(name: string, ctx: PreviewPickContext): PreviewRefusal | null {
  if (ctx.featureId === null) return null;
  const steps = stepsOfName(name);
  if (steps.includes(ctx.featureId)) return "madeByStep";
  const ids = ctx.timeline.map((f) => f.id);
  const own = ids.indexOf(ctx.featureId);
  return own >= 0 && steps.some((id) => ids.indexOf(id) > own) ? "madeLater" : null;
}

/** Why a click on this thing of the shown bodies cannot be used; null for everything that can be (and for things that are no face or edge of a body). */
export function previewRefusal(ref: EntityRef, bodies: readonly Pick<BodyView, "id" | "faces" | "edges">[], ctx: PreviewPickContext): PreviewRefusal | null {
  if (ref.kind !== "face" && ref.kind !== "edge") return null;
  const body = bodies.find((b) => b.id === ref.bodyId);
  const part = ref.kind === "face" ? body?.faces[ref.faceId] : body?.edges[ref.edgeId];
  return part ? refusalOfName(part.name, ctx) : null;
}

/** The shown bodies for the lookups that leave preview bodies out: after previewRefusal a name of a preview body counts like one of a finished body. */
export function nameableBodies(bodies: readonly BodyView[]): readonly BodyView[] {
  return bodies.some((b) => b.preview) ? bodies.map((b) => (b.preview ? { ...b, preview: false } : b)) : bodies;
}
